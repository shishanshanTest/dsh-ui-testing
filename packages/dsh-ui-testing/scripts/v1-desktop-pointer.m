// Exact AX target within the existing trusted Desktop; no broad event inspection.
#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>
static id attr(AXUIElementRef element, NSString *key){CFTypeRef v=NULL;return AXUIElementCopyAttributeValue(element,(__bridge CFStringRef)key,&v)==kAXErrorSuccess?CFBridgingRelease(v):nil;}
static NSString *label(AXUIElementRef element,NSString *key){id v=attr(element,key);return [v isKindOfClass:[NSString class]]?v:@"";}
int main(int argc,const char **argv){@autoreleasepool{
  if(argc!=4||!AXIsProcessTrusted())return 2;
  NSArray *a=[NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.deepseek.dsh"];
  if(a.count!=1)return 3; NSRunningApplication *app=a[0];if(![app.bundleURL.path isEqual:@"/Applications/DeepSeek Harness.app"])return 4;
  AXUIElementRef root=AXUIElementCreateApplication(app.processIdentifier);
  [app activateWithOptions:NSApplicationActivateIgnoringOtherApps];
  AXUIElementSetAttributeValue(root,CFSTR("AXFrontmost"),kCFBooleanTrue);
  NSArray *windows=nil;for(int i=0;i<20;i++){windows=attr(root,@"AXWindows");if(windows.count>0)break;[NSThread sleepForTimeInterval:0.075];}
  NSPredicate *standard=[NSPredicate predicateWithBlock:^BOOL(id ax, NSDictionary *bindings){return [label((__bridge AXUIElementRef)ax,@"AXSubrole") isEqual:@"AXStandardWindow"]; }];
  windows=[windows filteredArrayUsingPredicate:standard]; if(windows.count!=1){id focus=attr(root,@"AXFocusedWindow");if(!focus||![windows containsObject:focus])focus=attr(root,@"AXMainWindow");if(!focus||![windows containsObject:focus])return 5;windows=@[focus];}
  NSString *name=@(argv[2]),*role=@(argv[3]),*op=@(argv[1]);
  NSMutableArray *stack=[NSMutableArray arrayWithArray:windows],*matches=[NSMutableArray new];
  for(int i=0;stack.count;i++){if(i>6000)return 6;id node=stack.lastObject;[stack removeLastObject];AXUIElementRef e=(__bridge AXUIElementRef)node;
    if([label(e,@"AXRole") isEqual:role]&&([label(e,@"AXTitle") isEqual:name]||[label(e,@"AXDescription") isEqual:name]||[label(e,@"AXPlaceholderValue") isEqual:name]))[matches addObject:node];
    NSArray *children=attr(e,@"AXChildren");if([children isKindOfClass:[NSArray class]])[stack addObjectsFromArray:children];
  }
  if(matches.count!=1){fprintf(stderr,"matched %lu\n",matches.count);return 7;}
  AXUIElementRef e=(__bridge AXUIElementRef)matches[0];
  id pos=attr(e,@"AXPosition"),sz=attr(e,@"AXSize");CGPoint xy={0,0};CGSize wh={0,0};
  if(!pos||!sz||!AXValueGetValue((__bridge AXValueRef)pos,kAXValueCGPointType,&xy)||!AXValueGetValue((__bridge AXValueRef)sz,kAXValueCGSizeType,&wh))return 8;
  if([op isEqual:@"rect"]){printf("%.0f,%.0f,%.0f,%.0f\n",xy.x,xy.y,wh.width,wh.height);return 0;}
  if([op isEqual:@"click"]&&(wh.height<2||wh.width<2)){
    if(AXUIElementPerformAction(e,CFSTR("AXScrollToVisible"))!=kAXErrorSuccess)return 14;
    for(int i=0;i<10&&wh.height<2;i++){[NSThread sleepForTimeInterval:0.1];pos=attr(e,@"AXPosition");sz=attr(e,@"AXSize");
      if(!pos||!sz||!AXValueGetValue((__bridge AXValueRef)pos,kAXValueCGPointType,&xy)||!AXValueGetValue((__bridge AXValueRef)sz,kAXValueCGSizeType,&wh))return 8;
    }
  }
  if(![op isEqual:@"click"]||wh.width<2||wh.height<2)return 9;
  if(!app.active){[app activateWithOptions:NSApplicationActivateIgnoringOtherApps];AXUIElementSetAttributeValue(root,CFSTR("AXFrontmost"),kCFBooleanTrue);for(int i=0;i<20&&!app.active;i++)[NSThread sleepForTimeInterval:0.05];if(!app.active){fprintf(stderr,"Desktop is not foreground\n");return 10;}}
  CGPoint point=CGPointMake(xy.x+wh.width/2,xy.y+wh.height/2);AXUIElementRef hit=NULL;
  // Global hit-testing is required: a notification or another app can cover the Desktop.
  AXUIElementRef screen=AXUIElementCreateSystemWide();
  AXError hitStatus=AXUIElementCopyElementAtPosition(screen,point.x,point.y,&hit);
  CFRelease(screen);
  if(hitStatus!=kAXErrorSuccess||!hit)return 11;
  pid_t hitPid=0;
  if(AXUIElementGetPid(hit,&hitPid)!=kAXErrorSuccess||hitPid!=app.processIdentifier){CFRelease(hit);return 15;}
  BOOL owns=NO;id hitObject=CFBridgingRelease(hit);
  for(int i=0;i<5&&hitObject;i++){if(CFEqual((__bridge CFTypeRef)hitObject,e)){owns=YES;break;}hitObject=attr((__bridge AXUIElementRef)hitObject,@"AXParent");}
  if(!owns)return 12;
  CGEventRef down=CGEventCreateMouseEvent(NULL,kCGEventLeftMouseDown,point,kCGMouseButtonLeft),up=CGEventCreateMouseEvent(NULL,kCGEventLeftMouseUp,point,kCGMouseButtonLeft);
  if(!down||!up)return 13;CGEventPost(kCGHIDEventTap,down);CGEventPost(kCGHIDEventTap,up);CFRelease(down);CFRelease(up);printf("clicked\n");return 0;
}}
