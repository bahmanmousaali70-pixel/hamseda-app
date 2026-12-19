#!/usr/bin/env python3
"""Rotate the Refigho Android signing key in one safe pass.

Generates a fresh RSA-4096 PKCS12 keystore, writes an encrypted backup
(openssl aes-256-cbc, PBKDF2) containing the keystore plus its recovery
details, and uploads everything to GitHub Actions secrets:
  ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS,
  ANDROID_KEY_PASSWORD, ANDROID_KEYSTORE_BACKUP_PASSPHRASE

Passwords are generated in memory, never printed, never written to a plain
file. The only copies are the encrypted backup and GitHub secrets.

Requires the GitHub token to have the repository "Secrets" read/write
permission. Without it the upload fails with 403 and NOTHING is changed
(run with --check first to test permission without generating anything).

Usage:
  rotate-signing-key.py --check     # only test secrets-write permission
  rotate-signing-key.py --dry-run   # generate throwaway key, test backup, delete
  rotate-signing-key.py             # real rotation
"""
import base64, datetime, hashlib, io, json, os, secrets, subprocess, sys, tarfile, urllib.request, urllib.error
from pathlib import Path

sys.path.insert(0, "/tmp/refigho-signing-libs")
sys.path.insert(0, "/opt/muse/skills/custom-connector-setup/bin")

ALIAS = "refigho-upload"
BACKUP_DIR = Path.home() / "workspace" / "refigho-signing-backup"
REPO_API = "https://api.github.com/repos/bahmanmousaali70-pixel/hamseda-app"


def gh_call(method, path, body=None):
    from dynamic_credentials import add_surrogate_to_request
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(REPO_API + path, data=data, method=method,
        headers={"Accept": "application/vnd.github+json", "Content-Type": "application/json"})
    add_surrogate_to_request(req, "custom.github", allowed_hosts=["api.github.com"])
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(errors="replace")[:300]


def put_secret(name, value):
    from nacl import encoding, public
    status, pk = gh_call("GET", "/actions/secrets/public-key")
    if status != 200:
        return status
    sealed = public.SealedBox(public.PublicKey(pk["key"].encode(), encoding.Base64Encoder()))
    enc = base64.b64encode(sealed.encrypt(value.encode())).decode()
    status, _ = gh_call("PUT", f"/actions/secrets/{name}",
                        {"encrypted_value": enc, "key_id": pk["key_id"]})
    return status


def check_permission():
    s = put_secret("MUSE_SIGNING_WRITE_TEST", "test")
    print("put test secret:", s)
    if s in (201, 204):
        s2, _ = gh_call("DELETE", "/actions/secrets/MUSE_SIGNING_WRITE_TEST")
        print("delete test secret:", s2)
        return s2 in (204,)
    return False


def generate_keystore(store_password):
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa, padding
    from cryptography.hazmat.primitives.serialization import pkcs12
    from cryptography.x509.oid import NameOID

    key = rsa.generate_private_key(public_exponent=65537, key_size=4096)
    name = x509.Name([
        x509.NameAttribute(NameOID.COUNTRY_NAME, "IR"),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, "TapNFC"),
        x509.NameAttribute(NameOID.COMMON_NAME, "Refigho"),
    ])
    now = datetime.datetime.now(datetime.timezone.utc)
    cert = (x509.CertificateBuilder()
            .subject_name(name).issuer_name(name)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(days=1))
            .not_valid_after(now + datetime.timedelta(days=365 * 30))
            .sign(key, hashes.SHA256()))
    p12 = pkcs12.serialize_key_and_certificates(
        ALIAS.encode(), key, cert, None,
        serialization.BestAvailableEncryption(store_password.encode()))

    # Verify: reload, key matches cert, sign/verify roundtrip.
    k2, c2, _ = pkcs12.load_key_and_certificates(p12, store_password.encode())
    assert k2.public_key().public_numbers() == cert.public_key().public_numbers()
    sig = k2.sign(b"refigho-signing-test", padding.PKCS1v15(), hashes.SHA256())
    cert.public_key().verify(sig, b"refigho-signing-test", padding.PKCS1v15(), hashes.SHA256())
    der = cert.public_bytes(serialization.Encoding.DER)
    fp256 = ":".join(f"{b:02X}" for b in hashlib.sha256(der).digest())
    fp1 = ":".join(f"{b:02X}" for b in hashlib.sha1(der).digest())
    return p12, fp256, fp1


def make_encrypted_backup(p12, store_password, key_password, passphrase, fp256, fp1, out_path):
    recovery = (
        "Refigho Android signing key recovery\n"
        f"alias: {ALIAS}\n"
        f"store_password: {store_password}\n"
        f"key_password: {key_password}\n"
        f"sha256_fingerprint: {fp256}\n"
        f"sha1_fingerprint: {fp1}\n"
        f"created: {datetime.date.today().isoformat()}\n"
    ).encode()
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for fname, data in [("refigho-upload-key.p12", p12), ("recovery.txt", recovery)]:
            info = tarfile.TarInfo(fname)
            info.size = len(data)
            info.mode = 0o600
            tar.addfile(info, io.BytesIO(data))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, BACKUP_PASSPHRASE=passphrase)
    subprocess.run(["openssl", "enc", "-aes-256-cbc", "-pbkdf2", "-iter", "600000",
                    "-salt", "-pass", "env:BACKUP_PASSPHRASE", "-out", str(out_path)],
                   input=buf.getvalue(), env=env, check=True)
    os.chmod(out_path, 0o600)
    # Verify decrypt roundtrip without printing contents.
    env = dict(os.environ, BACKUP_PASSPHRASE=passphrase)
    dec = subprocess.run(["openssl", "enc", "-d", "-aes-256-cbc", "-pbkdf2", "-iter", "600000",
                          "-pass", "env:BACKUP_PASSPHRASE", "-in", str(out_path)],
                         env=env, check=True, capture_output=True).stdout
    with tarfile.open(fileobj=io.BytesIO(dec), mode="r:gz") as tar:
        names = tar.getnames()
    assert names == ["refigho-upload-key.p12", "recovery.txt"], names


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else "real"
    if mode == "--check":
        ok = check_permission()
        print("secrets write permission:", "OK" if ok else "MISSING (403)")
        return 0 if ok else 1

    store_password = secrets.token_urlsafe(36)
    # PKCS12 key entries are encrypted with the store password; Java/Gradle
    # require the key password to match it, so both secrets carry one value.
    key_password = store_password
    passphrase = secrets.token_urlsafe(36)
    p12, fp256, fp1 = generate_keystore(store_password)
    print("keystore generated and verified (reload + sign/verify OK)")
    print("SHA-256 fingerprint:", fp256)
    print("SHA-1 fingerprint:", fp1)

    if mode == "--dry-run":
        out = Path("/tmp/refigho-keystore-backup-dryrun.tar.gz.enc")
        make_encrypted_backup(p12, store_password, key_password, passphrase, fp256, fp1, out)
        print("encrypted backup created and decrypt-verified:", out)
        out.unlink()
        print("dry-run throwaway material deleted; nothing uploaded, nothing changed")
        return 0

    if not check_permission():
        print("ABORT: no secrets-write permission; keystore NOT rotated, nothing changed.")
        return 1
    out = BACKUP_DIR / f"refigho-keystore-backup-{datetime.date.today().isoformat()}.tar.gz.enc"
    make_encrypted_backup(p12, store_password, key_password, passphrase, fp256, fp1, out)
    print("encrypted backup:", out)
    # Passphrase first: if a later upload fails, the encrypted backup on
    # disk stays recoverable through the passphrase secret.
    values = {
        "ANDROID_KEYSTORE_BACKUP_PASSPHRASE": passphrase,
        "ANDROID_KEYSTORE_BASE64": base64.b64encode(p12).decode(),
        "ANDROID_KEYSTORE_PASSWORD": store_password,
        "ANDROID_KEY_ALIAS": ALIAS,
        "ANDROID_KEY_PASSWORD": key_password,
    }
    for name, value in values.items():
        for attempt in range(3):
            s = put_secret(name, value)
            if s in (201, 204):
                break
        print(f"secret {name}: {s}")
        if s not in (201, 204):
            print("FAILED mid-rotation; values are inside the encrypted backup, "
                  "passphrase secret may need manual recovery. Do not build until fixed.")
            return 1
    print("rotation complete. Now update EXPECTED fingerprint in both workflows to:")
    print(fp256)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
