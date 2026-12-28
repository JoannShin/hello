#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>

@interface ReferenceCardAppDelegate : NSObject <NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate>

@property (nonatomic, strong) NSWindow *window;
@property (nonatomic, strong) WKWebView *webView;

@end

@implementation ReferenceCardAppDelegate

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    [self buildMainMenu];

    NSBundle *bundle = [NSBundle mainBundle];
    NSString *htmlPath = [bundle pathForResource:@"app" ofType:@"html"];
    if (htmlPath == nil) {
        NSAlert *alert = [[NSAlert alloc] init];
        alert.messageText = @"app.html을 찾을 수 없습니다.";
        alert.informativeText = @"앱의 Contents/Resources 안에 app.html이 있어야 합니다.";
        [alert runModal];
        [NSApp terminate:nil];
        return;
    }

    WKWebViewConfiguration *configuration = [[WKWebViewConfiguration alloc] init];
    WKUserContentController *userContentController = [[WKUserContentController alloc] init];
    [userContentController addScriptMessageHandler:self name:@"referenceCard"];
    configuration.userContentController = userContentController;

    WKWebView *webView = [[WKWebView alloc] initWithFrame:NSMakeRect(0.0, 0.0, 720.0, 640.0) configuration:configuration];
    webView.navigationDelegate = self;
    self.webView = webView;

    NSView *contentView = self.window.contentView;
    webView.frame = contentView.bounds;
    webView.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    [contentView addSubview:webView];

    NSURL *htmlURL = [NSURL fileURLWithPath:htmlPath];
    [webView loadFileURL:htmlURL allowingReadAccessToURL:[htmlURL URLByDeletingLastPathComponent]];
}

- (void)buildMainMenu {
    NSMenu *barMenu = [[NSMenu alloc] init];

    NSMenu *appMenu = [[NSMenu alloc] init];
    NSMenuItem *appMenuItem = [[NSMenuItem alloc] initWithTitle:@"레퍼런스 카드" action:nil keyEquivalent:@""];
    [appMenu addItemWithTitle:@"종료" action:@selector(terminate:) keyEquivalent:@"q"];
    [appMenuItem setSubmenu:appMenu];
    [barMenu addItem:appMenuItem];

    NSMenu *fileMenu = [[NSMenu alloc] init];
    NSMenuItem *fileMenuItem = [[NSMenuItem alloc] initWithTitle:@"파일" action:nil keyEquivalent:@""];
    [fileMenu addItemWithTitle:@"종료" action:@selector(terminate:) keyEquivalent:@"q"];
    [fileMenuItem setSubmenu:fileMenu];
    [barMenu addItem:fileMenuItem];

    NSMenu *editMenu = [[NSMenu alloc] init];
    NSMenuItem *editMenuItem = [[NSMenuItem alloc] initWithTitle:@"편집" action:nil keyEquivalent:@""];
    [editMenu addItemWithTitle:@"복사" action:@selector(copy:) keyEquivalent:@"c"];
    [editMenu addItemWithTitle:@"붙이기" action:@selector(paste:) keyEquivalent:@"v"];
    [editMenu addItemWithTitle:@"전체 선택" action:@selector(selectAll:) keyEquivalent:@"a"];
    [editMenuItem setSubmenu:editMenu];
    [barMenu addItem:editMenuItem];

    [[NSApplication sharedApplication] setMainMenu:barMenu];
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)application {
    return YES;
}

- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)navigationAction decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    NSURL *url = navigationAction.request.URL;
    NSString *scheme = url.scheme.lowercaseString;

    if ([scheme isEqualToString:@"http"] || [scheme isEqualToString:@"https"]) {
        [[NSWorkspace sharedWorkspace] openURL:url];
        decisionHandler(WKNavigationActionPolicyCancel);
        return;
    }

    decisionHandler(WKNavigationActionPolicyAllow);
}

- (void)userContentController:(WKUserContentController *)userContentController didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![message.name isEqualToString:@"referenceCard"]) {
        return;
    }

    NSDictionary *body = message.body;
    if (![body isKindOfClass:[NSDictionary class]]) {
        return;
    }

    id type = body[@"type"];
    if (![type isEqualToString:@"copy"]) {
        return;
    }

    id text = body[@"text"];
    if (![text isKindOfClass:[NSString class]]) {
        text = @"";
    }

    NSPasteboard *pasteboard = [NSPasteboard generalPasteboard];
    [pasteboard declareTypes:@[ NSPasteboardTypeString ] owner:nil];
    BOOL copied = [pasteboard setString:(NSString *)text forType:NSPasteboardTypeString];

    NSString *javascript = copied ? @"window.__referenceCardCopyResult(true);" : @"window.__referenceCardCopyResult(false);";
    [self.webView evaluateJavaScript:javascript completionHandler:nil];
}

@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        NSApplication *application = [NSApplication sharedApplication];

        ReferenceCardAppDelegate *delegate = [[ReferenceCardAppDelegate alloc] init];
        application.delegate = delegate;

        NSRect contentRect = NSMakeRect(0.0, 0.0, 1100.0, 760.0);
        NSWindow *window = [[NSWindow alloc] initWithContentRect:contentRect
                                                     styleMask:(NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable)
                                                       backing:NSBackingStoreBuffered
                                                         defer:NO];
        [window setReleasedWhenClosed:NO];
        [window setTitle:@"레퍼런스 카드"];
        [window setMinSize:NSMakeSize(720.0, 560.0)];
        [window setAppearance:[NSAppearance appearanceNamed:NSAppearanceNameDarkAqua]];
        NSColor *darkBackground = [NSColor colorWithCalibratedRed:10.0 / 255.0 green:10.0 / 255.0 blue:10.0 / 255.0 alpha:1.0];
        [window setBackgroundColor:darkBackground];
        [window.contentView setWantsLayer:YES];
        window.contentView.layer.backgroundColor = darkBackground.CGColor;
        [window center];

        delegate.window = window;
        [window makeKeyAndOrderFront:nil];

        [application run];
    }
    return 0;
}