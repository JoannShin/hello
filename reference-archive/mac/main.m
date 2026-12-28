// PICKUT.app: 안에 든 서버를 켜고 브라우저로 연다. 앱을 끄면 서버도 꺼진다.
#import <AppKit/AppKit.h>
static NSString *const URL = @"http://127.0.0.1:4777/";

@interface App : NSObject <NSApplicationDelegate>
@property NSTask *server;
@property NSPipe *line; // 이 앱이 갑자기 꺼져도 끊긴 줄을 보고 서버가 스스로 꺼진다
@property BOOL quitting, ready;
@property NSString *target; // 웹에서 누른 영상과 시간
@end
@implementation App
- (void)open { if (getenv("PICKUT_QUIET")) { NSLog(@"열기 %@%@", URL, self.target ?: @""); self.target = nil; return; } /* 시험할 때 */ [NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:[URL stringByAppendingString:self.target ?: @""]]]; self.target = nil; }
/** 1: PICKUT이 켜져 있음, 0: 아무것도 없음, -1: 다른 프로그램이 쓰는 중 */
- (void)check:(void (^)(int))done {
  NSURLSessionConfiguration *c = NSURLSessionConfiguration.ephemeralSessionConfiguration;
  c.timeoutIntervalForRequest = 2; c.connectionProxyDictionary = @{};
  [[[NSURLSession sessionWithConfiguration:c] dataTaskWithURL:[NSURL URLWithString:URL] completionHandler:^(NSData *d, NSURLResponse *r, NSError *e) {
    NSString *s = d ? [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding] : @"";
    int state = [s containsString:@"<title>PICKUT"] ? 1 : e.code == NSURLErrorCannotConnectToHost ? 0 : -1;
    dispatch_async(dispatch_get_main_queue(), ^{ done(state); });
  }] resume];
}
- (void)fail:(NSString *)text {
  [NSApp activateIgnoringOtherApps:YES];
  NSAlert *a = [NSAlert new]; a.messageText = @"PICKUT을 켜지 못했어요"; a.informativeText = text;
  [a runModal]; [NSApp terminate:nil];
}
/** pickut://open?video=<번호>&t=<초>. 정해진 모양이 아니면 그냥 PICKUT만 연다 */
- (void)link:(NSAppleEventDescriptor *)event reply:(NSAppleEventDescriptor *)r {
  NSURLComponents *u = [NSURLComponents componentsWithString:[event paramDescriptorForKeyword:keyDirectObject].stringValue ?: @""];
  NSString *video = nil; double t = 0;
  for (NSURLQueryItem *q in u.queryItems) { if ([q.name isEqual:@"video"]) video = q.value; else if ([q.name isEqual:@"t"]) t = q.value.doubleValue; }
  if (video && [[NSUUID alloc] initWithUUIDString:video] && t >= 0 && t < 1e6) self.target = [NSString stringWithFormat:@"#video/%@/%.2f", video.lowercaseString, t];
  if (self.ready) [self open];
}
- (void)applicationWillFinishLaunching:(NSNotification *)n {
  [NSAppleEventManager.sharedAppleEventManager setEventHandler:self andSelector:@selector(link:reply:) forEventClass:kInternetEventClass andEventID:kAEGetURL];
}
- (void)applicationDidFinishLaunching:(NSNotification *)n {
  [self check:^(int state) {
    if (state == 1) { [self open]; [NSApp terminate:nil]; }
    else if (state < 0) [self fail:@"다른 프로그램이 4777번 자리를 쓰고 있어요. 그 프로그램을 끄고 다시 열어 주세요."];
    else [self start];
  }];
}
- (void)start {
  NSString *res = NSBundle.mainBundle.resourcePath;
  // 자료 폴더를 다른 곳에 둔 사람은 defaults로 정할 수 있다
  NSString *data = [NSUserDefaults.standardUserDefaults stringForKey:@"dataFolder"] ?: [NSSearchPathForDirectoriesInDomains(NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject stringByAppendingPathComponent:@"PICKUT"];
  [NSFileManager.defaultManager createDirectoryAtPath:data withIntermediateDirectories:YES attributes:nil error:nil];
  NSString *log = [data stringByAppendingPathComponent:@"log.txt"];
  [NSFileManager.defaultManager createFileAtPath:log contents:nil attributes:nil];
  NSMutableDictionary *env = NSProcessInfo.processInfo.environment.mutableCopy;
  [env removeObjectForKey:@"NODE_OPTIONS"]; env[@"ARCHIVE_DATA"] = data; env[@"PICKUT_APP"] = @"1"; env[@"PORT"] = @"4777";
  self.line = [NSPipe pipe]; self.server = [NSTask new];
  self.server.executableURL = [NSURL fileURLWithPath:[res stringByAppendingPathComponent:@"node"]];
  self.server.arguments = @[[res stringByAppendingPathComponent:@"app/server.js"]];
  self.server.environment = env; self.server.standardInput = self.line;
  NSFileHandle *out = [NSFileHandle fileHandleForWritingAtPath:log];
  self.server.standardOutput = out; self.server.standardError = out;
  __weak App *me = self;
  self.server.terminationHandler = ^(NSTask *t) { dispatch_async(dispatch_get_main_queue(), ^{ if (!me.quitting) [me fail:@"PICKUT이 갑자기 꺼졌어요. 다시 열어 주세요. 넣어 둔 자료는 그대로 있어요."]; }); };
  NSError *e = nil;
  if (![self.server launchAndReturnError:&e]) { [self fail:e.localizedDescription]; return; }
  [self wait:60];
}
- (void)wait:(int)left {
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC / 4), dispatch_get_main_queue(), ^{
    [self check:^(int state) { if (state == 1) { self.ready = YES; [self open]; } else if (self.server.running && left > 0) [self wait:left - 1]; else if (self.server.running) [self fail:@"준비가 너무 오래 걸려요. 잠시 뒤 다시 열어 주세요."]; }];
  });
}
- (BOOL)applicationShouldHandleReopen:(NSApplication *)a hasVisibleWindows:(BOOL)v { if (self.server.running) [self open]; return NO; }
- (void)applicationWillTerminate:(NSNotification *)n { self.quitting = YES; if (self.server.running) { [self.server terminate]; [self.server waitUntilExit]; } }
@end

int main(void) {
  @autoreleasepool {
    NSApplication *app = NSApplication.sharedApplication; App *d = [App new];
    app.delegate = d; [app setActivationPolicy:NSApplicationActivationPolicyRegular];
    NSMenu *bar = [NSMenu new], *menu = [NSMenu new]; NSMenuItem *top = [NSMenuItem new];
    [bar addItem:top]; top.submenu = menu;
    [menu addItemWithTitle:@"PICKUT 화면 열기" action:@selector(open) keyEquivalent:@"o"].target = d;
    [menu addItem:NSMenuItem.separatorItem];
    [menu addItemWithTitle:@"PICKUT 종료" action:@selector(terminate:) keyEquivalent:@"q"];
    app.mainMenu = bar; [app run];
  }
}
