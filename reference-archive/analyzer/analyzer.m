// 영상을 보는 도구. macOS에 들어 있는 Vision만 쓰고, 아무것도 밖으로 보내지 않는다.
//   analyzer video <영상 파일> <사진 저장 폴더> <사진 이름 앞부분>
//   analyzer image <사진 파일> <사진 저장 폴더> <사진 이름 앞부분>
//   analyzer serve   (켜 둔 채로 "video<탭>파일<탭>폴더<탭>이름" 줄을 받을 때마다 분석한다)
// 결과는 stdout에 JSON, 진행률은 stderr에 "P 0.42" 형식으로 낸다.
#import <AVFoundation/AVFoundation.h>
#import <AppKit/AppKit.h>
#import <Vision/Vision.h>
#import <SoundAnalysis/SoundAnalysis.h>

enum { GW = 32, GH = 18, BINS = 64 };
typedef struct { float rgb[GW * GH * 3]; float hist[BINS]; } Sig;

static void die(NSString *msg) {
  fprintf(stderr, "E %s\n", msg.UTF8String);
  exit(1);
}

static BOOL signature(CGImageRef img, Sig *s) {
  if (!img) return NO;
  uint8_t px[GW * GH * 4] = {0};
  CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGContextRef c = CGBitmapContextCreate(px, GW, GH, 8, GW * 4, cs, kCGImageAlphaNoneSkipLast);
  CGColorSpaceRelease(cs);
  if (!c) return NO;
  CGContextSetInterpolationQuality(c, kCGInterpolationMedium);
  CGContextDrawImage(c, CGRectMake(0, 0, GW, GH), img);
  CGContextRelease(c);
  memset(s, 0, sizeof(*s));
  for (int i = 0; i < GW * GH; i++) {
    int r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
    s->rgb[i * 3] = r / 255.f; s->rgb[i * 3 + 1] = g / 255.f; s->rgb[i * 3 + 2] = b / 255.f;
    s->hist[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)] += 1.f / (GW * GH);
  }
  return YES;
}
static float pixelDiff(const Sig *a, const Sig *b) {
  float t = 0;
  for (int i = 0; i < GW * GH * 3; i++) t += fabsf(a->rgb[i] - b->rgb[i]);
  return t / (GW * GH * 3);
}
static float histDiff(const Sig *a, const Sig *b) {
  float t = 0;
  for (int i = 0; i < BINS; i++) t += fabsf(a->hist[i] - b->hist[i]);
  return t / 2;
}
static BOOL isCut(const Sig *a, const Sig *b) {
  float p = pixelDiff(a, b);
  return p > 0.20f || (p > 0.11f && histDiff(a, b) > 0.25f);
}

static NSDictionary *look(NSArray *images) {
  NSMutableDictionary *labels = [NSMutableDictionary dictionary];
  NSMutableOrderedSet *texts = [NSMutableOrderedSet orderedSet];
  NSUInteger people = 0;
  double face = 0, lum = 0, sat = 0, warm = 0;
  for (id obj in images) {
    @autoreleasepool {
      CGImageRef img = (__bridge CGImageRef)obj;
      VNClassifyImageRequest *cls = [VNClassifyImageRequest new];
      VNRecognizeAnimalsRequest *ani = [VNRecognizeAnimalsRequest new];
      VNDetectHumanRectanglesRequest *hum = [VNDetectHumanRectanglesRequest new];
      hum.upperBodyOnly = NO;
      VNDetectFaceRectanglesRequest *fac = [VNDetectFaceRectanglesRequest new];
      VNRecognizeTextRequest *txt = [VNRecognizeTextRequest new];
      txt.recognitionLevel = VNRequestTextRecognitionLevelAccurate;
      txt.recognitionLanguages = @[ @"ko-KR", @"en-US" ];
      VNDetectTextRectanglesRequest *any = [VNDetectTextRectanglesRequest new];
      VNImageRequestHandler *h = [[VNImageRequestHandler alloc] initWithCGImage:img options:@{}];
      NSError *err = nil;
      if (![h performRequests:@[ cls, ani, hum, fac, any ] error:&err])
        fprintf(stderr, "W %s\n", err.localizedDescription.UTF8String);
      // 글자 읽기가 가장 느리다. 가운데 장은 항상 읽고, 나머지는 글자처럼 보이는 것이 있을 때만 읽는다
      if (any.results.count || obj == images[images.count / 2]) [h performRequests:@[ txt ] error:nil];

      void (^add)(NSString *, double) = ^(NSString *k, double v) {
        if (v > [labels[k] doubleValue]) labels[k] = @(round(v * 1000) / 1000);
      };
      for (VNClassificationObservation *o in cls.results)
        if (o.confidence >= 0.12 && [o hasMinimumRecall:0.01 forPrecision:0.7]) add(o.identifier, o.confidence);
      for (VNRecognizedObjectObservation *o in ani.results)
        for (VNClassificationObservation *l in o.labels) add(l.identifier.lowercaseString, l.confidence);
      NSUInteger n = 0;
      for (VNHumanObservation *o in hum.results) if (o.confidence > 0.6) n++;
      for (VNFaceObservation *o in fac.results)
        if (o.confidence > 0.6) face = MAX(face, o.boundingBox.size.height);
      people = MAX(people, MAX(n, (NSUInteger)fac.results.count));
      for (VNRecognizedTextObservation *o in txt.results) {
        VNRecognizedText *t = [o topCandidates:1].firstObject;
        if (t.confidence >= 0.5 && t.string.length >= 2 && o.boundingBox.size.height > 0.025) [texts addObject:t.string];
      }
      Sig s;
      if (signature(img, &s)) {
        double L = 0, S = 0, W = 0;
        for (int i = 0; i < GW * GH; i++) {
          float r = s.rgb[i * 3], g = s.rgb[i * 3 + 1], b = s.rgb[i * 3 + 2];
          float mx = MAX(r, MAX(g, b)), mn = MIN(r, MIN(g, b));
          L += 0.2126 * r + 0.7152 * g + 0.0722 * b; S += mx - mn; W += r - b;
        }
        lum += L / (GW * GH); sat += S / (GW * GH); warm += W / (GW * GH);
      }
    }
  }
  double n = MAX((NSUInteger)1, images.count);
  return @{ @"labels" : labels, @"text" : texts.array, @"people" : @(people), @"face" : @(face),
            @"lum" : @(lum / n), @"sat" : @(sat / n), @"warm" : @(warm / n) };
}

static NSString *saveThumb(CGImageRef img, NSString *dir, NSString *name) {
  double w = CGImageGetWidth(img), h = CGImageGetHeight(img), k = MIN(1, 640 / MAX(w, h));
  size_t W = MAX(1, round(w * k)), H = MAX(1, round(h * k));
  CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
  CGContextRef c = CGBitmapContextCreate(NULL, W, H, 8, 0, cs, kCGImageAlphaNoneSkipLast);
  CGColorSpaceRelease(cs);
  CGContextSetInterpolationQuality(c, kCGInterpolationHigh);
  CGContextDrawImage(c, CGRectMake(0, 0, W, H), img);
  CGImageRef small = CGBitmapContextCreateImage(c);
  CGContextRelease(c);
  NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithCGImage:small];
  CGImageRelease(small);
  NSData *d = [rep representationUsingType:NSBitmapImageFileTypeJPEG properties:@{ NSImageCompressionFactor : @0.82 }];
  if (![d writeToFile:[dir stringByAppendingPathComponent:name] atomically:YES]) die(@"사진을 저장하지 못했어요");
  return name;
}

static CGImageRef frameAt(AVAssetImageGenerator *g, double t) {
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
  return [g copyCGImageAtTime:CMTimeMakeWithSeconds(t, 6000) actualTime:NULL error:NULL];
#pragma clang diagnostic pop
}

static AVAssetImageGenerator *generator(AVAsset *asset, double tolerance) {
  AVAssetImageGenerator *g = [AVAssetImageGenerator assetImageGeneratorWithAsset:asset];
  g.appliesPreferredTrackTransform = YES;
  g.maximumSize = CGSizeMake(960, 960);
  g.requestedTimeToleranceBefore = g.requestedTimeToleranceAfter = CMTimeMakeWithSeconds(tolerance, 6000);
  return g;
}

// 진행률은 여러 일을 동시에 해도 뒤로 가지 않게 한 곳에서 센다
static double sum = 0, shown = 0;
static void progress(double base, double span, size_t total) {
  static NSLock *lock; static dispatch_once_t once;
  dispatch_once(&once, ^{ lock = [NSLock new]; });
  [lock lock];
  if (base >= 0) sum = MAX(sum, base);
  sum += span / MAX((size_t)1, total);
  if (sum - shown >= 0.01) { shown = sum; fprintf(stderr, "P %.3f\n", MIN(sum, 1)); }
  [lock unlock];
}

// 영상을 처음부터 끝까지 읽으며 모든 화면을 작게 줄여 기억한다. 구간을 나눠 동시에 읽는다.
typedef struct { double t; uint8_t px[GW * GH * 3]; } Mini;
enum { SHRINK = 4, WORKERS = 4, LOOKERS = 6 };

static NSData *readAll(AVAsset *asset, AVAssetTrack *track, double dur) {
  NSMutableArray *parts = [NSMutableArray array];
  for (int i = 0; i < WORKERS; i++) [parts addObject:[NSMutableData data]];
  __block BOOL failed = NO;
  dispatch_apply(WORKERS, DISPATCH_APPLY_AUTO, ^(size_t i) {
    @autoreleasepool {
      AVAssetReader *r = [AVAssetReader assetReaderWithAsset:asset error:nil];
      AVAssetReaderTrackOutput *o = [AVAssetReaderTrackOutput assetReaderTrackOutputWithTrack:track outputSettings:@{
        (id)kCVPixelBufferPixelFormatTypeKey : @(kCVPixelFormatType_32BGRA),
        (id)kCVPixelBufferWidthKey : @(GW * SHRINK), (id)kCVPixelBufferHeightKey : @(GH * SHRINK) }];
      o.alwaysCopiesSampleData = NO;
      if (!r || ![r canAddOutput:o]) { failed = YES; return; }
      [r addOutput:o];
      double a = dur * i / WORKERS, b = dur * (i + 1) / WORKERS;
      r.timeRange = CMTimeRangeFromTimeToTime(CMTimeMakeWithSeconds(a, 60000), i + 1 == WORKERS ? kCMTimePositiveInfinity : CMTimeMakeWithSeconds(b, 60000));
      if (![r startReading]) { failed = YES; return; }
      NSMutableData *out = parts[i];
      double last = a;
      while (!failed) {
        @autoreleasepool {
          CMSampleBufferRef sb = [o copyNextSampleBuffer];
          if (!sb) break;
          CVPixelBufferRef pb = CMSampleBufferGetImageBuffer(sb);
          if (pb) {
            Mini m; m.t = CMTimeGetSeconds(CMSampleBufferGetPresentationTimeStamp(sb));
            CVPixelBufferLockBaseAddress(pb, kCVPixelBufferLock_ReadOnly);
            const uint8_t *base = CVPixelBufferGetBaseAddress(pb); size_t row = CVPixelBufferGetBytesPerRow(pb);
            for (int y = 0; y < GH; y++) for (int x = 0; x < GW; x++) {
              int c[3] = {0};
              for (int v = 0; v < SHRINK; v++) for (int u = 0; u < SHRINK; u++) {
                const uint8_t *q = base + (y * SHRINK + v) * row + (x * SHRINK + u) * 4;
                c[0] += q[2]; c[1] += q[1]; c[2] += q[0];
              }
              for (int k = 0; k < 3; k++) m.px[(y * GW + x) * 3 + k] = c[k] / (SHRINK * SHRINK);
            }
            CVPixelBufferUnlockBaseAddress(pb, kCVPixelBufferLock_ReadOnly);
            [out appendBytes:&m length:sizeof m];
            if (m.t - last > 1) { progress(-1, 0.5 * (m.t - last) / dur, 1); last = m.t; }
          }
          CFRelease(sb);
        }
      }
      if (r.status != AVAssetReaderStatusCompleted) failed = YES;
    }
  });
  if (failed) return nil;
  NSMutableData *all = [NSMutableData data];
  for (NSData *d in parts) [all appendData:d];
  return all.length ? all : nil;
}
static BOOL sigFromMini(const Mini *m, Sig *s) {
  memset(s, 0, sizeof *s);
  for (int i = 0; i < GW * GH; i++) {
    const uint8_t *q = m->px + i * 3;
    for (int k = 0; k < 3; k++) s->rgb[i * 3 + k] = q[k] / 255.f;
    s->hist[(q[0] >> 6) * 16 + (q[1] >> 6) * 4 + (q[2] >> 6)] += 1.f / (GW * GH);
  }
  return YES;
}

// 소리를 듣고 말소리, 노래, 웃음 같은 것이 언제 나오는지 적는다. 소리는 저장하지 않는다.
@interface Ear : NSObject <SNResultsObserving>
@property NSMutableArray *heard; // [시작, 끝, { 이름: 정도 }]
@end
@implementation Ear
- (void)request:(id<SNRequest>)r didProduceResult:(id<SNResult>)x {
  if (![x isKindOfClass:SNClassificationResult.class]) return;
  SNClassificationResult *c = (SNClassificationResult *)x;
  NSMutableDictionary *d = [NSMutableDictionary dictionary];
  for (NSString *k in @[ @"speech", @"singing", @"laughter", @"cheering", @"applause", @"rain" ]) {
    double v = [c classificationForIdentifier:k].confidence;
    if (v > 0.3) d[k] = @(v);
  }
  double a = CMTimeGetSeconds(c.timeRange.start);
  if (d.count) [self.heard addObject:@[ @(a), @(a + CMTimeGetSeconds(c.timeRange.duration)), d ]];
}
@end
static NSArray *hearAll(NSString *path) {
  NSError *e = nil;
  SNAudioFileAnalyzer *f = [[SNAudioFileAnalyzer alloc] initWithURL:[NSURL fileURLWithPath:path] error:&e];
  SNClassifySoundRequest *r = f ? [[SNClassifySoundRequest alloc] initWithClassifierIdentifier:SNClassifierIdentifierVersion1 error:&e] : nil;
  Ear *ear = [Ear new]; ear.heard = [NSMutableArray array];
  if (!r) return @[]; // 소리가 없는 영상
  r.windowDuration = CMTimeMakeWithSeconds(1, 48000); r.overlapFactor = 0;
  if ([f addRequest:r withObserver:ear error:&e]) [f analyze];
  return ear.heard;
}
/** 장면 동안 들린 소리의 평균 정도. 잠깐 스친 소리는 작게 나온다 */
static NSDictionary *soundsIn(NSArray *heard, double a, double b) {
  NSMutableDictionary *sum = [NSMutableDictionary dictionary];
  for (NSArray *h in heard) {
    double over = MIN(b, [h[1] doubleValue]) - MAX(a, [h[0] doubleValue]);
    if (over > 0) for (NSString *k in h[2]) sum[k] = @([sum[k] doubleValue] + over * [h[2][k] doubleValue]);
  }
  for (NSString *k in sum.allKeys) sum[k] = @(round(MIN(1, [sum[k] doubleValue] / MAX(0.1, b - a)) * 1000) / 1000);
  return sum;
}

static NSArray *video(NSString *path, NSString *dir, NSString *prefix, double *outDur, double *outFps) {
  AVURLAsset *asset = [AVURLAsset URLAssetWithURL:[NSURL fileURLWithPath:path]
                                          options:@{ AVURLAssetPreferPreciseDurationAndTimingKey : @YES }];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
  AVAssetTrack *track = [asset tracksWithMediaType:AVMediaTypeVideo].firstObject;
#pragma clang diagnostic pop
  if (!track) die(@"영상으로 읽을 수 없는 파일이에요");
  double dur = CMTimeGetSeconds(asset.duration);
  if (!(dur > 0)) die(@"영상 길이를 읽지 못했어요");
  *outDur = dur; *outFps = track.nominalFrameRate;
  __block NSArray *heard = @[];
  dispatch_group_t ears = dispatch_group_create();
  dispatch_group_async(ears, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{ @autoreleasepool { heard = hearAll(path); } });
  double step = MAX(0.4, dur / 600);

  // 1) 일정 간격으로 비교해 화면이 확 바뀌는 곳을 찾고, 그 사이를 반씩 좁혀 정확한 시간을 잡는다.
  //    10분까지는 통째로 읽어 두고 비교한다. 더 길면 필요한 화면만 찾아가며 꺼내는 쪽이 빠르다.
  NSData *all = dur <= 600 ? readAll(asset, track, dur) : nil;
  const Mini *minis = all.bytes; size_t miniCount = all.length / sizeof(Mini);
  size_t samples = (size_t)ceil(dur / step), chunk = (samples + WORKERS - 1) / WORKERS;
  NSMutableArray *found = [NSMutableArray array];
  for (int i = 0; i < WORKERS; i++) [found addObject:[NSMutableArray array]];
  __block BOOL any = NO;
  dispatch_apply(WORKERS, DISPATCH_APPLY_AUTO, ^(size_t w) {
    AVAssetImageGenerator *loose = all ? nil : generator(asset, 0.04), *exact = all ? nil : generator(asset, 0);
    BOOL (^at)(double, BOOL, Sig *) = ^BOOL(double t, BOOL precise, Sig *s) {
      if (all) {
        size_t lo = 0, hi = miniCount; // t에 화면에 떠 있던 장
        while (hi - lo > 1) { size_t mid = (lo + hi) / 2; if (minis[mid].t <= t + 1e-6) lo = mid; else hi = mid; }
        return sigFromMini(&minis[lo], s);
      }
      CGImageRef img = frameAt(precise ? exact : loose, t);
      BOOL ok = signature(img, s);
      if (img) CGImageRelease(img);
      return ok;
    };
    Sig prev, s; BOOL has = NO; double prevT = 0;
    size_t from = w * chunk, to = MIN(samples, from + chunk);
    for (size_t i = from ? from - 1 : 0; i < to; i++) {
      @autoreleasepool {
        double t = i * step;
        if (!at(t, NO, &s)) continue;
        if (has && isCut(&prev, &s)) {
          double lo = prevT, hi = t; Sig ms;
          for (int k = 0; k < (all ? 7 : 4); k++) {
            double mid = (lo + hi) / 2;
            if (!at(mid, YES, &ms)) break;
            if (pixelDiff(&ms, &prev) < pixelDiff(&ms, &s)) lo = mid; else hi = mid;
          }
          [found[w] addObject:@(hi)];
        }
        prev = s; prevT = t; has = YES;
        if (!all) progress(-1, 0.5, samples);
      }
    }
    if (has) any = YES;
  });
  if (!any) die(@"영상 화면을 읽지 못했어요");
  NSMutableArray *starts = [NSMutableArray arrayWithObject:@0];
  for (NSArray *f in found) for (NSNumber *t in f)
    if (t.doubleValue - [starts.lastObject doubleValue] >= 0.5) [starts addObject:t];
  progress(0.5, 0, 1);

  // 2) 여러 장면을 동시에, 장면마다 세 장씩 보고 키워드를 모은다
  size_t count = starts.count;
  NSMutableArray *scenes = [NSMutableArray array];
  for (size_t i = 0; i < count; i++) [scenes addObject:NSNull.null];
  NSLock *lock = [NSLock new];
  __block size_t next = 0;
  dispatch_apply(MIN(count, (size_t)LOOKERS), DISPATCH_APPLY_AUTO, ^(size_t w) {
    AVAssetImageGenerator *g = generator(asset, 0.04);
    for (;;) @autoreleasepool {
      [lock lock]; size_t i = next++; [lock unlock];
      if (i >= count) break;
      double a = [starts[i] doubleValue], b = i + 1 < count ? [starts[i + 1] doubleValue] : dur;
      NSMutableArray *imgs = [NSMutableArray array];
      id middle = nil;
      for (NSNumber *f in @[ @0.2, @0.5, @0.8 ]) {
        CGImageRef img = frameAt(g, a + (b - a) * f.doubleValue);
        if (!img) continue;
        id o = CFBridgingRelease(img);
        [imgs addObject:o];
        if (!middle || f.doubleValue == 0.5) middle = o;
      }
      if (middle) {
        NSMutableDictionary *d = [look(imgs) mutableCopy];
        d[@"start"] = @(round(a * 100) / 100); d[@"end"] = @(round(b * 100) / 100);
        d[@"thumb"] = saveThumb((__bridge CGImageRef)middle, dir, [NSString stringWithFormat:@"%@-%03zu.jpg", prefix, i + 1]);
        [lock lock]; scenes[i] = d; [lock unlock];
      }
      progress(-1, 0.5, count);
    }
  });
  [scenes removeObject:NSNull.null];
  dispatch_group_wait(ears, DISPATCH_TIME_FOREVER);
  for (NSMutableDictionary *d in scenes) d[@"sounds"] = soundsIn(heard, [d[@"start"] doubleValue], [d[@"end"] doubleValue]);
  return scenes;
}

// macOS는 AI를 처음 쓸 때 준비 시간이 길다. 앱을 켤 때 글자가 있는 그림을 한 번 보여 줘서 미리 끝낸다.
static void warm(void) {
  NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:960 pixelsHigh:540 bitsPerSample:8
    samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
  NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithBitmapImageRep:rep];
  [NSColor.whiteColor set]; NSRectFill(NSMakeRect(0, 0, 960, 540));
  [@"준비 Ready" drawAtPoint:NSMakePoint(200, 220) withAttributes:@{ NSFontAttributeName : [NSFont boldSystemFontOfSize:80] }];
  look(@[ (__bridge id)rep.CGImage ]);
}

static void run(NSString *mode, NSString *path, NSString *dir, NSString *prefix) {
  double dur = 0, fps = 0;
  NSArray *scenes;
  sum = shown = 0;
  if ([mode isEqual:@"video"]) {
    scenes = video(path, dir, prefix, &dur, &fps);
  } else {
    CGImageSourceRef src = CGImageSourceCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:path], NULL);
    CGImageRef img = src ? CGImageSourceCreateImageAtIndex(src, 0, NULL) : NULL;
    if (src) CFRelease(src);
    if (!img) die(@"사진으로 읽을 수 없는 파일이에요");
    id keep = CFBridgingRelease(img);
    NSMutableDictionary *d = [look(@[ keep ]) mutableCopy];
    d[@"thumb"] = saveThumb(img, dir, [prefix stringByAppendingString:@".jpg"]);
    scenes = @[ d ];
  }
  NSData *json = [NSJSONSerialization dataWithJSONObject:@{ @"duration" : @(dur), @"fps" : @(round(fps)), @"scenes" : scenes } options:0 error:nil];
  fwrite(json.bytes, 1, json.length, stdout);
  fputc('\n', stdout);
  fflush(stdout);
}

int main(int argc, const char **argv) {
  @autoreleasepool {
    if (argc == 5) { run(@(argv[1]), @(argv[2]), @(argv[3]), @(argv[4])); return 0; }
    if (argc != 2 || strcmp(argv[1], "serve")) die(@"사용법: analyzer video|image <파일> <폴더> <이름>, 또는 analyzer serve");
  }
  @autoreleasepool { warm(); }
  char *line = NULL; size_t cap = 0; ssize_t n;
  while ((n = getline(&line, &cap, stdin)) > 0) {
    @autoreleasepool {
      if (line[n - 1] == '\n') line[n - 1] = 0;
      NSArray *a = [@(line) componentsSeparatedByString:@"\t"];
      if (a.count != 4) die(@"요청을 읽지 못했어요");
      run(a[0], a[1], a[2], a[3]);
    }
  }
  return 0;
}
