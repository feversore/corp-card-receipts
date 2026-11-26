package kr.pionnet.receipts;
import android.app.*;
import android.os.*;
import android.content.*;
import android.net.Uri;
import android.provider.MediaStore;
import android.security.keystore.*;
import android.util.Base64;
import android.webkit.*;
import android.widget.FrameLayout;
import org.json.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import java.security.KeyStore;
import java.nio.charset.StandardCharsets;
import java.io.*;
import java.util.*;

public class Main extends Activity {
    static final String SITE="https://corp-card-receipts-demo.feversore.chatgpt.site", COMPANY="https://world.pionnet.co.kr:8096";
    WebView ui; WebView[] company=new WebView[2]; String[] navigation=new String[2]; String driver;
    ValueCallback<Uri[]> picker; Uri capture;
    String asset(String name)throws IOException{
        try(InputStream in=getAssets().open(name);Scanner scanner=new Scanner(in,"UTF-8").useDelimiter("\\A")){return scanner.next();}
    }
    static boolean at(String url,String origin){
        if(url==null)return false;
        Uri u=Uri.parse(url),o=Uri.parse(origin);
        return "https".equals(u.getScheme())&&o.getHost().equals(u.getHost())&&o.getPort()==u.getPort()&&u.getUserInfo()==null;
    }
    void settings(WebView w){
        WebSettings s=w.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        try{driver=asset("intranet.js")+"\nconst configuration="+asset("pionworld.json")+";";}catch(Exception e){finish();return;}
        FrameLayout root=new FrameLayout(this);root.setFitsSystemWindows(true);setContentView(root);
        for(int i=0;i<2;i++){final int index=i;WebView w=new WebView(this);company[i]=w;settings(w);root.addView(w,new FrameLayout.LayoutParams(1,1));
            w.setWebViewClient(new WebViewClient(){
                public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){return !at(req.getUrl().toString(),COMPANY);}
                public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){
                    return at(req.getUrl().toString(),COMPANY)?null:new WebResourceResponse("text/plain","utf-8",new ByteArrayInputStream(new byte[0]));
                }
                public void onPageFinished(WebView v,String url){if(navigation[index]!=null&&at(url,COMPANY)){reply(navigation[index],true,null);navigation[index]=null;}}
            });
            w.setWebChromeClient(new WebChromeClient(){
                public boolean onJsAlert(WebView v,String url,String msg,JsResult r){r.confirm();return true;}
                public boolean onJsConfirm(WebView v,String url,String msg,JsResult r){
                    if(at(url,COMPANY)&&saving[index]&&savePrompt(msg)){saving[index]=false;r.confirm();}else r.cancel();return true;
                }
            });
        }
        ui=new WebView(this);settings(ui);ui.getSettings().setUserAgentString(ui.getSettings().getUserAgentString()+" ReceiptDevice/1");
        root.addView(ui);ui.setWebViewClient(new WebViewClient(){
            public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return !"https".equals(r.getUrl().getScheme());}
        });
        ui.setWebChromeClient(new WebChromeClient(){
            public boolean onJsPrompt(WebView w,String url,String message,String payload,JsPromptResult result){
                if(!"receipt-device".equals(message)||!at(url,SITE)||!at(w.getUrl(),SITE)){result.cancel();return true;}
                result.confirm("");w.post(()->dispatch(payload));return true;
            }
            public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> cb,FileChooserParams opt){
                if(!at(w.getUrl(),SITE))return false;
                if(picker!=null)picker.onReceiveValue(null);picker=cb;capture=null;
                try{Intent intent;
                    if(opt.isCaptureEnabled()){
                        capture=Uri.parse("content://kr.pionnet.receipts.camera/capture.jpg");new File(getCacheDir(),"capture.jpg").delete();
                        intent=new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT,capture);
                        intent.setClipData(ClipData.newRawUri("receipt",capture));intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
                    }else{intent=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,opt.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);}
                    startActivityForResult(intent,51);
                }catch(Exception e){cb.onReceiveValue(null);picker=null;}
                return true;
            }
        });
        ui.loadUrl(SITE+"/");
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);if(request!=51||picker==null)return;
        ArrayList<Uri> list=new ArrayList<>();
        if(result==RESULT_OK){if(capture!=null)list.add(capture);else if(data!=null&&data.getClipData()!=null){ClipData clip=data.getClipData();for(int i=0;i<clip.getItemCount();i++)list.add(clip.getItemAt(i).getUri());}else if(data!=null&&data.getData()!=null)list.add(data.getData());}
        picker.onReceiveValue(list.isEmpty()?null:list.toArray(new Uri[0]));picker=null;capture=null;
    }
    final boolean[] saving=new boolean[2];
    static boolean savePrompt(String m){return m.matches("\\s*(?:저장|등록)\\s*(?:하시겠습니까|할까요)\\s*[?？]\\s*");}
    JSONObject vault(JSONObject newValue)throws Exception{
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(!ks.containsAlias("receipt-login")){
            KeyGenerator generator=KeyGenerator.getInstance("AES","AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder("receipt-login",KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());generator.generateKey();
        }
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");java.security.Key key=ks.getKey("receipt-login",null);
        android.content.SharedPreferences prefs=getSharedPreferences("receipt",MODE_PRIVATE);
        if(newValue!=null){
            cipher.init(Cipher.ENCRYPT_MODE,key);
            String body=Base64.encodeToString(cipher.doFinal(newValue.toString().getBytes(StandardCharsets.UTF_8)),Base64.NO_WRAP);
            if(!prefs.edit().putString("iv",Base64.encodeToString(cipher.getIV(),Base64.NO_WRAP)).putString("value",body).commit())throw new IOException();
            return null;
        }
        cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,Base64.decode(prefs.getString("iv",""),Base64.DEFAULT)));
        return new JSONObject(new String(cipher.doFinal(Base64.decode(prefs.getString("value",""),Base64.DEFAULT)),StandardCharsets.UTF_8));
    }
    void reply(String id,Object value,String error){
        if(!at(ui.getUrl(),SITE))return;
        try{ui.evaluateJavascript("if(location.origin==="+JSONObject.quote(SITE)+")window.receiptNativeReply?.apply(null,"+new JSONArray().put(id).put(value==null?JSONObject.NULL:value).put(error==null?JSONObject.NULL:error)+")",null);}catch(Exception ignored){}
    }
    void dispatch(String message){
        String id="";
        try{
            if(!at(ui.getUrl(),SITE))return;
            JSONObject req=new JSONObject(message),a=req.getJSONObject("args");id=req.getString("id");final String callback=id;
            int index="verify".equals(a.optString("view"))?1:0;WebView w=company[index];String cmd=req.getString("command");
            if(cmd.equals("navigate")){
                saving[index]=false;navigation[index]=id;w.loadUrl(COMPANY+("login".equals(a.optString("path"))?"/":"/main/Main.do"));return;
            }
            if(cmd.equals("notify")){
                NotificationManager manager=getSystemService(NotificationManager.class);
                if(manager.areNotificationsEnabled()){
                    manager.createNotificationChannel(new NotificationChannel("receipts","영수증 등록",NotificationManager.IMPORTANCE_DEFAULT));
                    Notification notice=new Notification.Builder(this,"receipts").setSmallIcon(android.R.drawable.checkbox_on_background).setContentTitle("영수증 등록 완료").setAutoCancel(true).build();
                    manager.notify(a.getString("job"),1,notice);
                }
                reply(id,true,null);return;
            }
            if(cmd.equals("remember")){vault(new JSONObject().put("login",a.getString("login")).put("password",a.getString("password")));reply(id,true,null);return;}
            if(!at(w.getUrl(),COMPANY))throw new IOException();
            String op;
            if(cmd.equals("signIn")){op=cmd;if(!a.has("password"))a=vault(null);}
            else if(cmd.equals("action")){op=a.getString("op");if(op.equals("signIn"))throw new IOException();}
            else throw new IOException();
            if(op.equals("save"))saving[index]=true;
            String script="(()=>{try{"+driver+"return {value:companyAction("+JSONObject.quote(op)+","+a+",configuration)};}catch(e){return {error:String(e.message)};}})()";
            w.evaluateJavascript(script,raw->{try{JSONObject obj=new JSONObject(raw);reply(callback,obj.opt("value"),obj.optString("error",null));}catch(Exception e){reply(callback,null,"인트라넷 응답을 확인해 주세요.");}});
        }catch(Exception e){reply(id,null,"인트라넷 연결 또는 저장된 로그인 정보를 확인해 주세요.");}
    }
    @Override public void onBackPressed(){if(ui.canGoBack())ui.goBack();else super.onBackPressed();}
}
