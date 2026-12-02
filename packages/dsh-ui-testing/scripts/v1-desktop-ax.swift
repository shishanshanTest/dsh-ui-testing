// Narrow macOS Accessibility helper for the existing Desktop, not a debugger.
import AppKit
import ApplicationServices
import Foundation
func fail(_ text: String) -> Never { FileHandle.standardError.write(Data((text+"\n").utf8)); exit(1) }
func value(_ element: AXUIElement, _ key: String) -> CFTypeRef? {
    var v: CFTypeRef?; return AXUIElementCopyAttributeValue(element,key as CFString,&v)==.success ? v : nil
}
func str(_ element: AXUIElement, _ key: String) -> String { value(element,key) as? String ?? "" }
func children(_ element: AXUIElement, _ key: String = "AXChildren") -> [AXUIElement] { value(element,key) as? [AXUIElement] ?? [] }
func position(_ element: AXUIElement) -> CGPoint? {
    guard let raw=value(element,"AXPosition"), CFGetTypeID(raw)==AXValueGetTypeID() else { return nil }
    var point=CGPoint.zero; return AXValueGetValue(raw as! AXValue,.cgPoint,&point) ? point:nil
}
func size(_ element: AXUIElement) -> CGSize? {
    guard let raw=value(element,"AXSize"), CFGetTypeID(raw)==AXValueGetTypeID() else { return nil }
    var sz=CGSize.zero; return AXValueGetValue(raw as! AXValue,.cgSize,&sz) ? sz:nil
}
let args=Array(CommandLine.arguments.dropFirst());guard !args.isEmpty,AXIsProcessTrusted() else {fail("AX unavailable or arguments missing")}
let hosts=NSRunningApplication.runningApplications(withBundleIdentifier:"com.deepseek.dsh").filter{$0.bundleURL?.path=="/Applications/DeepSeek Harness.app"}
guard hosts.count==1 else{fail("Desktop missing or ambiguous")}
let app=AXUIElementCreateApplication(hosts[0].processIdentifier); AXUIElementSetMessagingTimeout(app,2)
let windows=children(app,"AXWindows").filter{str($0,"AXSubrole")=="AXStandardWindow"}
guard windows.count==1 else{fail("Desktop standard window missing or ambiguous")}
let window=windows[0]
var nodes=[AXUIElement](), stack=[window]
while let next=stack.popLast(){nodes.append(next);if nodes.count>6000{fail("AX element budget")};stack.append(contentsOf:children(next).reversed())}
let scopes=nodes.filter{str($0,"AXRole")=="AXWebArea"}; guard scopes.count==1 else{fail("Desktop web area missing or ambiguous")}
nodes=[];stack=scopes
while let next=stack.popLast(){nodes.append(next);if nodes.count>6000{fail("web area element budget")};stack.append(contentsOf:children(next).reversed())}
let labelAttrs=["AXTitle","AXDescription","AXHelp","AXPlaceholderValue","AXValue"]
func labels(_ e:AXUIElement)->[String] { labelAttrs.compactMap{ k in if k=="AXValue"&&str(e,"AXRole") != "AXStaticText" { return nil }; let v=str(e,k);return v.isEmpty || v.count>256 ? nil:v } }
let role=args.count>2 ? args[2]:""
if args[0]=="window-id" {
    let infos=CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements],kCGNullWindowID) as? [[String:Any]] ?? []
    let ids=infos.compactMap{row -> Int? in guard row[kCGWindowOwnerPID as String] as? Int==Int(hosts[0].processIdentifier),row[kCGWindowLayer as String] as? Int==0 else{return nil};return row[kCGWindowNumber as String] as? Int}
    guard ids.count==1 else{fail("Desktop is not uniquely visible")};print(ids[0]);exit(0)
}
guard args.count>=2,!args[1].isEmpty,args[1].count<=100 else{fail("bounded label required")}
if args[0]=="scan" {
    let prefix=args[1]=="*" ? "":args[1];var count=0
    for node in nodes where role.isEmpty || str(node,"AXRole")==role {
        let texts=Array(Set(labels(node).filter{$0.localizedCaseInsensitiveContains(prefix)||prefix.isEmpty})).sorted()
        if texts.isEmpty {continue}; count+=1;if count>80{break}
        print("\(str(node,"AXRole"))\t\(texts.joined(separator:" | "))")
    }
    exit(0)
}
let matches=nodes.filter{(role.isEmpty || str($0,"AXRole")==role) && labels($0).contains(args[1])}
guard matches.count==1 else{fail("AX target not unique (\(matches.count))")}
let node=matches[0]
let r=str(node,"AXRole")
if args[0]=="rect", let p=position(node), let s=size(node) {print("\(Int(p.x)),\(Int(p.y)),\(Int(s.width)),\(Int(s.height))");exit(0)}
if args[0]=="press", !role.isEmpty, ["AXButton","AXLink","AXCheckBox","AXRadioButton","AXMenuItem","AXTab"].contains(r) {
    guard AXUIElementPerformAction(node,"AXPress" as CFString)==.success else{fail("AXPress denied")};print("pressed");exit(0)
}
if args[0]=="set",args.count==4,["AXTextField","AXTextArea","AXComboBox"].contains(r),args[3].count<=8192 {
    var allowed=DarwinBoolean(false);guard AXUIElementIsAttributeSettable(node,"AXValue" as CFString,&allowed)==.success,allowed.boolValue else{fail("AXValue not settable")}
    guard AXUIElementSetAttributeValue(node,"AXValue" as CFString,args[3] as CFTypeRef)==.success else{fail("AX value change denied")};print("set");exit(0)
}
fail("unsupported AX action")
