import UIKit
import WebKit
import Security
import UserNotifications

@main
final class App: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = ReceiptController()
        self.window = window
        window.makeKeyAndVisible()
        return true
    }
}

final class ReceiptController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    let site = "https://corp-card-receipts-demo.feversore.chatgpt.site"
    let company = "https://world.pionnet.co.kr:8096"
    var ui: WKWebView!
    var views: [WKWebView] = []
    var pending: [ObjectIdentifier: (WKNavigation, String)] = [:]
    var saving = Set<ObjectIdentifier>()
    var driver = ""

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        guard let js = Bundle.main.url(forResource:"intranet",withExtension:"js"),
              let config = Bundle.main.url(forResource:"pionworld",withExtension:"json"),
              let script = try? String(contentsOf:js,encoding:.utf8),
              let map = try? String(contentsOf:config,encoding:.utf8) else { return }
        driver = script + "\nconst configuration=" + map + ";"
        for _ in 0..<2 {
            let w = WKWebView(frame:CGRect(x:0,y:0,width:1,height:1))
            w.navigationDelegate=self; w.uiDelegate=self; view.addSubview(w); views.append(w)
        }
        let cfg = WKWebViewConfiguration()
        cfg.applicationNameForUserAgent = "ReceiptDevice/1"
        cfg.userContentController.add(self,name:"receiptDevice")
        ui = WKWebView(frame:.zero,configuration:cfg)
        ui.navigationDelegate=self; ui.uiDelegate=self
        ui.translatesAutoresizingMaskIntoConstraints=false; view.addSubview(ui)
        let safe=view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([ui.leadingAnchor.constraint(equalTo:safe.leadingAnchor),ui.trailingAnchor.constraint(equalTo:safe.trailingAnchor),ui.topAnchor.constraint(equalTo:safe.topAnchor),ui.bottomAnchor.constraint(equalTo:safe.bottomAnchor)])
        ui.load(URLRequest(url:URL(string:site)!))
    }
    func at(_ url: URL?, _ origin:String) -> Bool {
        guard let url=url, let allowed=URL(string:origin) else{return false}
        return url.scheme=="https" && url.host==allowed.host && (url.port ?? 443)==(allowed.port ?? 443) && url.user==nil && url.password==nil
    }
    func webView(_ w:WKWebView,decidePolicyFor a:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void){
        let url=a.request.url
        let allowed = w===ui ? url?.scheme=="https" : at(url,company) || url?.absoluteString=="about:blank"
        decisionHandler(allowed ? .allow : .cancel)
    }
    func webView(_ w:WKWebView,didFinish nav:WKNavigation!){
        let k=ObjectIdentifier(w)
        if let (expected,id)=pending[k],expected===nav,at(w.url,company){
            pending.removeValue(forKey:k);reply(id,true,nil)
        }
    }
    func webView(_ w:WKWebView,didFailProvisionalNavigation nav:WKNavigation!,withError error:Error){navigationError(w,nav)}
    func webView(_ w:WKWebView,didFail nav:WKNavigation!,withError error:Error){navigationError(w,nav)}
    func navigationError(_ w:WKWebView,_ nav:WKNavigation?){
        let k=ObjectIdentifier(w)
        if let (expected,id)=pending[k],expected===nav{pending.removeValue(forKey:k);reply(id,nil,"인트라넷에 연결할 수 없습니다.")}
    }
    func webView(_ w:WKWebView,runJavaScriptAlertPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping ()->Void){completionHandler()}
    func webView(_ w:WKWebView,runJavaScriptConfirmPanelWithMessage message:String,initiatedByFrame frame:WKFrameInfo,completionHandler:@escaping (Bool)->Void){
        let key=ObjectIdentifier(w)
        let approved=saving.contains(key) && at(frame.request.url,company) && message.trimmingCharacters(in:.whitespacesAndNewlines).range(of:"^(저장|등록)\\s*(하시겠습니까|할까요)\\s*[?？]$",options:.regularExpression) != nil
        if approved{saving.remove(key)}
        completionHandler(approved)
    }
    func userContentController(_ controller:WKUserContentController,didReceive message:WKScriptMessage){
        guard message.webView===ui, message.frameInfo.isMainFrame, at(message.frameInfo.request.url,site),at(ui.url,site),
              let raw=message.body as? String, let data=raw.data(using:.utf8),
              let req=(try? JSONSerialization.jsonObject(with:data)) as? [String:Any],
              let cmd=req["command"] as? String, let id=req["id"] as? String,var args=req["args"] as? [String:Any] else{return}
        let w=views[(args["view"] as? String=="verify") ? 1 : 0]
        do{
            switch cmd {
            case "navigate":
                let key=ObjectIdentifier(w);saving.remove(key)
                let path=args["path"] as? String=="login" ? "/" : "/main/Main.do"
                let url=URL(string:company+path)!
                guard let nav=w.load(URLRequest(url:url,cachePolicy:.reloadIgnoringLocalCacheData)) else{throw DeviceError.unavailable}
                pending[key]=(nav,id)
            case "notify":
                if let job=args["job"] as? String{
                    let center=UNUserNotificationCenter.current()
                    center.getNotificationSettings{settings in
                        guard settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional else{return}
                        let content=UNMutableNotificationContent();content.title="영수증 등록 완료"
                        center.add(UNNotificationRequest(identifier:job,content:content,trigger:nil))
                    }
                }
                reply(id,true,nil)
            case "remember":
                guard let login=args["login"] as? String,let password=args["password"] as? String else{throw DeviceError.unavailable}
                try saveCredentials(["login":login,"password":password]);reply(id,true,nil)
            case "signIn","action":
                guard at(w.url,company) else{throw DeviceError.unavailable}
                var op=args["op"] as? String ?? ""
                if cmd=="signIn"{op="signIn";if args["password"]==nil{args=try credentials()}}
                else if op=="signIn"{throw DeviceError.unavailable}
                if op=="save"{saving.insert(ObjectIdentifier(w))}
                w.callAsyncJavaScript(driver+"return companyAction(operation,input,configuration);",arguments:["operation":op,"input":args],in:nil,in:.defaultClient){res in
                    switch res{case .success(let v): self.reply(id,v,nil)
                    case .failure: self.reply(id,nil,"인트라넷 화면과 연결 상태를 확인해 주세요.")}
                }
            default:throw DeviceError.unavailable
            }
        }catch{reply(id,nil,"인트라넷 연결 또는 저장된 로그인 정보를 확인해 주세요.")}
    }
    func reply(_ id:String,_ value:Any?,_ error:String?){
        guard at(ui.url,site) else{return}
        ui.callAsyncJavaScript("if(location.origin===origin)window.receiptNativeReply?.(id,value,error)",arguments:["origin":site,"id":id,"value":value ?? NSNull(),"error":(error as Any?) ?? NSNull()],in:nil,in:.page,completionHandler:nil)
    }
    enum DeviceError: Error{case unavailable}
    var query:[String:Any]{[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"kr.pionnet.receipts",kSecAttrAccount as String:"intranet"]}
    func saveCredentials(_ value:[String:String])throws{
        let data=try JSONSerialization.data(withJSONObject:value)
        let attrs:[String:Any]=[kSecValueData as String:data,kSecAttrAccessible as String:kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        let result=SecItemUpdate(query as CFDictionary,attrs as CFDictionary)
        if result==errSecItemNotFound{
            guard SecItemAdd(query.merging(attrs){_,v in v} as CFDictionary,nil)==errSecSuccess else{throw DeviceError.unavailable}
        }else if result != errSecSuccess{throw DeviceError.unavailable}
    }
    func credentials()throws->[String:Any]{
        var q=query;q[kSecReturnData as String]=true
        var result:CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary,&result)==errSecSuccess,let data=result as? Data,let dict=try JSONSerialization.jsonObject(with:data) as? [String:Any] else{throw DeviceError.unavailable}
        return dict
    }
}
