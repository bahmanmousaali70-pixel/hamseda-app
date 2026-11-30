package com.refigho.app;

import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream;
import java.io.*;
import java.util.Arrays;

/** Streaming BSDIFF40 applier. Does not load either APK into memory. */
public final class ApkDeltaPatcher {
    private static final int HEADER = 32;
    private static final long MAX_OUTPUT = 512L * 1024L * 1024L;
    private ApkDeltaPatcher() {}

    public static void apply(File oldApk, File patchFile, File outputApk) throws IOException {
        try (RandomAccessFile patch = new RandomAccessFile(patchFile, "r");
             RandomAccessFile old = new RandomAccessFile(oldApk, "r")) {
            if (patch.length() < HEADER) throw new IOException("Truncated BSDIFF header");
            byte[] header = new byte[HEADER];
            patch.readFully(header);
            if (header[0]!='B'||header[1]!='S'||header[2]!='D'||header[3]!='I'||
                header[4]!='F'||header[5]!='F'||header[6]!='4'||header[7]!='0')
                throw new IOException("Unsupported patch format");
            long ctrlLen = offtin(header, 8), diffLen = offtin(header, 16), newSize = offtin(header, 24);
            if (ctrlLen < 0 || diffLen < 0 || newSize < 1 || newSize > MAX_OUTPUT ||
                HEADER + ctrlLen + diffLen > patch.length()) throw new IOException("Invalid patch lengths");
            long extraLen = patch.length() - HEADER - ctrlLen - diffLen;
            try (InputStream ctrl = bzSlice(patchFile, HEADER, ctrlLen);
                 InputStream diff = bzSlice(patchFile, HEADER + ctrlLen, diffLen);
                 InputStream extra = bzSlice(patchFile, HEADER + ctrlLen + diffLen, extraLen);
                 BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(outputApk), 65536)) {
                byte[] oldBuf = new byte[65536], diffBuf = new byte[65536], extraBuf = new byte[65536];
                long oldPos = 0, newPos = 0;
                while (newPos < newSize) {
                    long add = readLong(ctrl), copy = readLong(ctrl), seek = readLong(ctrl);
                    if (add < 0 || copy < 0 || add > newSize - newPos || copy > newSize - newPos - add) throw new IOException("Invalid control tuple");
                    long left = add;
                    while (left > 0) {
                        int n = (int)Math.min(oldBuf.length, left);
                        readFully(diff, diffBuf, n);
                        Arrays.fill(oldBuf, 0, n, (byte)0);
                        long sourceStart = Math.max(0L, oldPos);
                        int destinationStart = (int)Math.min(n, Math.max(0L, -oldPos));
                        if (sourceStart < old.length() && destinationStart < n) {
                            old.seek(sourceStart);
                            int available = (int)Math.min(n - destinationStart, old.length() - sourceStart);
                            old.readFully(oldBuf, destinationStart, available);
                        }
                        for (int i=0;i<n;i++) diffBuf[i] = (byte)(diffBuf[i] + oldBuf[i]);
                        out.write(diffBuf, 0, n);
                        oldPos += n; newPos += n; left -= n;
                    }
                    left = copy;
                    while (left > 0) {
                        int n = (int)Math.min(extraBuf.length, left);
                        readFully(extra, extraBuf, n);
                        out.write(extraBuf, 0, n);
                        newPos += n; left -= n;
                    }
                    oldPos += seek;
                }
            }
        }
        if (!outputApk.isFile() || outputApk.length() == 0) throw new IOException("Patch output is empty");
    }

    private static InputStream bzSlice(File file, long offset, long length) throws IOException {
        RandomAccessFile raf = new RandomAccessFile(file, "r");
        raf.seek(offset);
        InputStream bounded = new InputStream() {
            long remaining = length;
            public int read() throws IOException {
                if (remaining <= 0) return -1;
                int v = raf.read(); if (v >= 0) remaining--; return v;
            }
            public int read(byte[] b, int off, int len) throws IOException {
                if (remaining <= 0) return -1;
                int n = raf.read(b, off, (int)Math.min(len, remaining));
                if (n > 0) remaining -= n;
                return n;
            }
            public void close() throws IOException { raf.close(); }
        };
        return new BZip2CompressorInputStream(bounded, true);
    }

    private static void readFully(InputStream in, byte[] b, int n) throws IOException {
        int off=0;
        while(off<n) { int r=in.read(b,off,n-off); if(r<0) throw new EOFException("Truncated patch stream"); off+=r; }
    }
    private static long readLong(InputStream in) throws IOException {
        byte[] b=new byte[8]; readFully(in,b,8); return offtin(b,0);
    }
    private static long offtin(byte[] b, int off) {
        long y = b[off+7] & 0x7f;
        for (int i=6;i>=0;i--) y = y*256 + (b[off+i]&0xffL);
        return (b[off+7]&0x80)!=0 ? -y : y;
    }
}
