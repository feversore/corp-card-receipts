import SwiftUI
import UIKit
import WebKit
import Security
import UserNotifications

final class ReceiptController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    let site = "https://corp-card-receipts-demo.feversore.chatgpt.site"
    let company = "https://world.pionnet.co.kr:8096"
    var ui: WKWebView!
    var views: [WKWebView] = []
    var pending: [ObjectIdentifier: (WKNavigation, String)] = [:]
    var saving = Set<ObjectIdentifier>()
    private var driver = ""
    private var account: UIHostingController<AccountEntry>?
    private var accountPage: AccountPage?
    private let mediaPicker = ReceiptImagePicker()
    private var localPageURL: URL { URL(string: site + "/iphone-installed")! }

    private func isAppPage(_ url: URL?) -> Bool {
        at(url, site) && url?.path == localPageURL.path && url?.query == nil
    }

    private func showAccount(_ args: [String: Any]) {
        guard let kind = args["kind"] as? String, let page = AccountPage(rawValue: kind) else {
            hideAccount()
            return
        }
        guard accountPage != page else { return }
        hideAccount()
        let entry = AccountEntry(page: page, first: args["first"] as? String ?? "",
                                 second: args["last"] as? String ?? "") { [weak self] fields in
            guard let self = self else { return }
            self.hideAccount()
            self.ui.callAsyncJavaScript("return window.receiptAccountSubmit(kind, fields)",
                arguments: ["kind": page.rawValue, "fields": fields], in: nil, in: .page) { [weak self] result in
                if case .failure = result { self?.showAccount(args) }
                if case .success(let value) = result, (value as? Bool) != true { self?.showAccount(args) }
            }
        }
        let host = UIHostingController(rootView: entry)
        account = host
        accountPage = page
        addChild(host)
        host.view.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(host.view)
        NSLayoutConstraint.activate([
            host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            host.view.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor)
        ])
        host.didMove(toParent: self)
        ui.accessibilityElementsHidden = true
    }

    private func hideAccount() {
        guard let host = account else { return }
        host.view.endEditing(true)
        host.willMove(toParent: nil)
        host.view.removeFromSuperview()
        host.removeFromParent()
        account = nil
        accountPage = nil
        ui.accessibilityElementsHidden = false
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        for _ in 0..<2 {
            let w = WKWebView(frame:CGRect(x:0,y:0,width:1,height:1))
            w.isUserInteractionEnabled = false; w.accessibilityElementsHidden = true
            w.navigationDelegate=self; w.uiDelegate=self; view.addSubview(w); views.append(w)
        }
        let cfg = WKWebViewConfiguration()
        cfg.applicationNameForUserAgent = "ReceiptDevice/1"
        if let expiry = ReceiptCreditWindow.verifiedUntil {
            let milliseconds = Int64(expiry.timeIntervalSince1970 * 1000)
            let setting = WKUserScript(source: "window.receiptCreditExpiry = \(milliseconds);",
                                       injectionTime: .atDocumentStart, forMainFrameOnly: true)
            cfg.userContentController.addUserScript(setting)
        }
        let handler = ReceiptMessageHandler(self)
        cfg.userContentController.add(handler, name: "receiptDevice")
        cfg.userContentController.add(handler, name: "receiptInterface")
        ui = WKWebView(frame:.zero,configuration:cfg)
        ui.navigationDelegate=self; ui.uiDelegate=self
        ui.translatesAutoresizingMaskIntoConstraints=false; view.addSubview(ui)
        let safe=view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([ui.leadingAnchor.constraint(equalTo:safe.leadingAnchor),ui.trailingAnchor.constraint(equalTo:safe.trailingAnchor),ui.topAnchor.constraint(equalTo:safe.topAnchor),ui.bottomAnchor.constraint(equalTo:safe.bottomAnchor)])
        guard let script = try? ReceiptDriver.load(),
              let resource = Bundle.module.url(forResource: "index", withExtension: "html", subdirectory: "Client"),
              let data = try? Data(contentsOf: resource) else {
            let label = UILabel()
            label.text = "앱 화면 파일을 열 수 없습니다. 프로젝트 ZIP을 다시 풀어 주세요."
            label.numberOfLines = 0
            label.frame = view.bounds.insetBy(dx: 24, dy: 24)
            label.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(label)
            return
        }
        driver = script
        let response = URLResponse(url: localPageURL, mimeType: "text/html", expectedContentLength: data.count, textEncodingName: "utf-8")
        ui.loadSimulatedRequest(URLRequest(url: localPageURL), response: response, responseData: data)
    }
    func at(_ url: URL?, _ origin:String) -> Bool {
        guard let url=url, let allowed=URL(string:origin) else{return false}
        return url.scheme=="https" && url.host==allowed.host && (url.port ?? 443)==(allowed.port ?? 443) && url.user==nil && url.password==nil
    }
    func webView(_ w:WKWebView,decidePolicyFor a:WKNavigationAction,decisionHandler:@escaping (WKNavigationActionPolicy)->Void){
        let url=a.request.url
        let allowed = w===ui ? isAppPage(url) : at(url,company) || url?.absoluteString=="about:blank"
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
        guard message.webView === ui, message.frameInfo.isMainFrame,
              isAppPage(message.frameInfo.request.url), isAppPage(ui.url) else { return }
        if message.name == "receiptInterface", let args = message.body as? [String: Any] {
            showAccount(args)
            return
        }
        guard message.name == "receiptDevice", let raw=message.body as? String, let data=raw.data(using:.utf8),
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
                w.callAsyncJavaScript(driver+"try { return {value:companyAction(operation,input,configuration)} } catch (e) { return {error:String(e.message)} }",arguments:["operation":op,"input":args],in:nil,in:.defaultClient){res in
                    if op == "save" { self.saving.remove(ObjectIdentifier(w)) }
                    switch res{case .success(let v):
                        guard let envelope = v as? [String: Any] else {
                            self.reply(id,nil,"인트라넷 응답을 확인해 주세요."); return
                        }
                        self.reply(id,envelope["value"],envelope["error"] as? String)
                    case .failure: self.reply(id,nil,"인트라넷 화면과 연결 상태를 확인해 주세요.")}
                }
            default:throw DeviceError.unavailable
            }
        }catch{reply(id,nil,"인트라넷 연결 또는 저장된 로그인 정보를 확인해 주세요.")}
    }
    func reply(_ id:String,_ value:Any?,_ error:String?){
        guard isAppPage(ui.url) else{return}
        ui.callAsyncJavaScript("if(location.origin===origin)window.receiptNativeReply?.(id,value,error)",arguments:["origin":site,"id":id,"value":value ?? NSNull(),"error":(error as Any?) ?? NSNull()],in:nil,in:.page,completionHandler:nil)
    }
    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(webView === ui && frame.isMainFrame && isAppPage(frame.request.url)
                        && type == .camera ? .prompt : .deny)
    }
    @available(iOS 18.4, *)
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        guard webView === ui, frame.isMainFrame, isAppPage(frame.request.url) else {
            completionHandler(nil); return
        }
        webView.evaluateJavaScript("window.receiptPickerKind") { [weak self] value, _ in
            guard let self = self, let kind = value as? String, ["photos","file"].contains(kind) else {
                completionHandler(nil); return
            }
            self.mediaPicker.open(kind, from: self, complete: completionHandler) { [weak self] message in
                self?.ui.callAsyncJavaScript("window.receiptPickerError(message)", arguments: ["message":message],
                                             in: nil, in: .page, completionHandler: nil)
            }
        }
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


private final class ReceiptMessageHandler: NSObject, WKScriptMessageHandler {
    weak var controller: ReceiptController?
    init(_ controller: ReceiptController) { self.controller = controller }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        controller?.userContentController(userContentController, didReceive: message)
    }
}
