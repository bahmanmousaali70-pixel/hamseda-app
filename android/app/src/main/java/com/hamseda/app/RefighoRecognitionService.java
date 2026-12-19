package com.refigho.app;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionService;
import android.speech.SpeechRecognizer;
import java.io.File;
import java.util.ArrayList;
import org.json.JSONObject;
import org.vosk.Model;
import org.vosk.Recognizer;
import org.vosk.android.SpeechService;
/** Offline Persian voice-input service: appears in Android voice input list and types in any app via keyboard mic. */
public class RefighoRecognitionService extends RecognitionService {
 private final Handler main=new Handler(Looper.getMainLooper());
 private Callback callback; private SpeechService speech; private Recognizer recognizer; private Model model; private boolean finished;
 private final Runnable timeout=()->finishError(SpeechRecognizer.ERROR_SPEECH_TIMEOUT);
 @Override protected void onStartListening(Intent intent, Callback cb){
  stopInternal(); callback=cb; finished=false;
  try{cb.readyForSpeech(new Bundle()); cb.beginningOfSpeech();}catch(Exception ignored){}
  main.postDelayed(timeout,20000);
  new Thread(()->{
   try{
    File root=WakeWordForegroundService.ensureBundledOrExistingModel(this);
    model=new Model(root.getAbsolutePath()); recognizer=new Recognizer(model,16000f); speech=new SpeechService(recognizer,16000f);
    boolean ok=speech.startListening(new org.vosk.android.RecognitionListener(){
     public void onPartialResult(String h){String t=field(h,"partial"); if(!t.isEmpty()) main.post(()->sendPartial(t));}
     public void onResult(String h){String t=field(h,"text"); if(!t.isEmpty()) main.post(()->finishResults(t));}
     public void onFinalResult(String h){String t=field(h,"text"); main.post(()->{if(t.isEmpty())finishError(SpeechRecognizer.ERROR_NO_MATCH); else finishResults(t);});}
     public void onError(Exception e){main.post(()->finishError(SpeechRecognizer.ERROR_AUDIO));}
     public void onTimeout(){main.post(()->finishError(SpeechRecognizer.ERROR_SPEECH_TIMEOUT));}
    });
    if(!ok) main.post(()->finishError(SpeechRecognizer.ERROR_AUDIO));
   }catch(Exception e){main.post(()->finishError(SpeechRecognizer.ERROR_SERVER));}
  },"RefighoVoiceInput").start();
 }
 @Override protected void onCancel(Callback cb){finished=true; main.removeCallbacks(timeout); stopInternal();}
 @Override protected void onStopListening(Callback cb){ if(speech!=null){try{speech.stop();}catch(Exception ignored){}} main.postDelayed(timeout,2500); }
 @Override public void onDestroy(){main.removeCallbacks(timeout); stopInternal(); super.onDestroy();}
 private void sendPartial(String t){if(finished||callback==null)return; Bundle b=new Bundle(); ArrayList<String> a=new ArrayList<>();a.add(t);b.putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION,a); try{callback.partialResults(b);}catch(Exception ignored){}}
 private void finishResults(String t){if(finished)return; finished=true; main.removeCallbacks(timeout); Bundle b=new Bundle(); ArrayList<String> a=new ArrayList<>();a.add(t);b.putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION,a); b.putFloatArray(SpeechRecognizer.CONFIDENCE_SCORES,new float[]{0.9f}); try{if(callback!=null){callback.endOfSpeech();callback.results(b);}}catch(Exception ignored){} stopInternal();}
 private void finishError(int code){if(finished)return; finished=true; main.removeCallbacks(timeout); try{if(callback!=null)callback.error(code);}catch(Exception ignored){} stopInternal();}
 private void stopInternal(){SpeechService s=speech;Recognizer r=recognizer;Model m=model;speech=null;recognizer=null;model=null; new Thread(()->{try{if(s!=null){s.stop();s.shutdown();}}catch(Exception ignored){} try{if(r!=null)r.close();}catch(Exception ignored){} try{if(m!=null)m.close();}catch(Exception ignored){}}).start();}
 private String field(String json,String key){try{return new JSONObject(json).optString(key,"").trim();}catch(Exception e){return "";}}
}
