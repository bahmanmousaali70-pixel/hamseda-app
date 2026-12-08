package com.refigho.app;

import org.apache.commons.compress.compressors.bzip2.BZip2CompressorOutputStream;
import org.junit.Test;
import java.io.*;
import java.nio.file.Files;
import java.util.Arrays;
import static org.junit.Assert.assertArrayEquals;

public class ApkDeltaPatcherTest {
    @Test public void appliesStreamingBsdiffPatch() throws Exception {
        File dir=Files.createTempDirectory("refigho-bsdiff-test").toFile();
        byte[] oldBytes=new byte[]{1,2,3,4};
        byte[] target=new byte[]{1,2,9,4,5};
        File old=new File(dir,"old.apk"), patch=new File(dir,"delta.patch"), output=new File(dir,"new.apk");
        Files.write(old.toPath(),oldBytes);

        ByteArrayOutputStream ctrlRaw=new ByteArrayOutputStream();
        writeOffset(ctrlRaw,4); writeOffset(ctrlRaw,1); writeOffset(ctrlRaw,0);
        ByteArrayOutputStream diffRaw=new ByteArrayOutputStream();
        for(int i=0;i<4;i++) diffRaw.write((target[i]-oldBytes[i])&255);
        ByteArrayOutputStream extraRaw=new ByteArrayOutputStream(); extraRaw.write(target[4]);
        byte[] ctrl=bzip(ctrlRaw.toByteArray()), diff=bzip(diffRaw.toByteArray()), extra=bzip(extraRaw.toByteArray());

        try(FileOutputStream out=new FileOutputStream(patch)){
            out.write(new byte[]{'B','S','D','I','F','F','4','0'});
            writeOffset(out,ctrl.length); writeOffset(out,diff.length); writeOffset(out,target.length);
            out.write(ctrl); out.write(diff); out.write(extra);
        }
        ApkDeltaPatcher.apply(old,patch,output);
        assertArrayEquals(target,Files.readAllBytes(output.toPath()));
    }

    private static byte[] bzip(byte[] value)throws IOException{
        ByteArrayOutputStream out=new ByteArrayOutputStream();
        try(BZip2CompressorOutputStream bz=new BZip2CompressorOutputStream(out)){bz.write(value);}
        return out.toByteArray();
    }
    private static void writeOffset(OutputStream out,long value)throws IOException{
        long magnitude=Math.abs(value); byte[] b=new byte[8];
        for(int i=0;i<8;i++){b[i]=(byte)(magnitude&255);magnitude>>=8;}
        if(value<0)b[7]|=(byte)0x80;
        out.write(b);
    }
}
