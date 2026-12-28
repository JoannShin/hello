// 시험용 영상 만들기: 사진 여러 장을 장면당 2초씩, 천천히 움직이며 이어 붙인다
//   make-video <결과.mp4> <사진>...
#import <AVFoundation/AVFoundation.h>
#import <ImageIO/ImageIO.h>
int main(int argc, const char **argv) {
  @autoreleasepool {
    int W = 1280, H = 720, FPS = 24, PER = 48;
    NSURL *out = [NSURL fileURLWithPath:@(argv[1])];
    [[NSFileManager defaultManager] removeItemAtURL:out error:nil];
    AVAssetWriter *w = [AVAssetWriter assetWriterWithURL:out fileType:AVFileTypeMPEG4 error:nil];
    AVAssetWriterInput *in = [AVAssetWriterInput assetWriterInputWithMediaType:AVMediaTypeVideo
      outputSettings:@{ AVVideoCodecKey : AVVideoCodecTypeH264, AVVideoWidthKey : @(W), AVVideoHeightKey : @(H) }];
    AVAssetWriterInputPixelBufferAdaptor *ad = [AVAssetWriterInputPixelBufferAdaptor
      assetWriterInputPixelBufferAdaptorWithAssetWriterInput:in
      sourcePixelBufferAttributes:@{ (id)kCVPixelBufferPixelFormatTypeKey : @(kCVPixelFormatType_32ARGB),
        (id)kCVPixelBufferWidthKey : @(W), (id)kCVPixelBufferHeightKey : @(H) }];
    [w addInput:in]; [w startWriting]; [w startSessionAtSourceTime:kCMTimeZero];
    CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    int f = 0;
    for (int a = 2; a < argc; a++) {
      CGImageSourceRef src = CGImageSourceCreateWithURL((__bridge CFURLRef)[NSURL fileURLWithPath:@(argv[a])], NULL);
      CGImageRef img = src ? CGImageSourceCreateThumbnailAtIndex(src, 0, (__bridge CFDictionaryRef)@{
        (id)kCGImageSourceCreateThumbnailFromImageAlways : @YES, (id)kCGImageSourceThumbnailMaxPixelSize : @1600 }) : NULL;
      if (!img) { fprintf(stderr, "사진을 못 읽음: %s\n", argv[a]); return 1; }
      double iw = CGImageGetWidth(img), ih = CGImageGetHeight(img);
      for (int i = 0; i < PER; i++, f++) @autoreleasepool {
        while (!in.readyForMoreMediaData) usleep(2000);
        CVPixelBufferRef pb = NULL;
        CVPixelBufferPoolCreatePixelBuffer(NULL, ad.pixelBufferPool, &pb);
        CVPixelBufferLockBaseAddress(pb, 0);
        CGContextRef c = CGBitmapContextCreate(CVPixelBufferGetBaseAddress(pb), W, H, 8, CVPixelBufferGetBytesPerRow(pb), cs, kCGImageAlphaNoneSkipFirst);
        double k = MAX(W / iw, H / ih) * (1.05 + 0.1 * i / PER);
        CGContextDrawImage(c, CGRectMake((W - iw * k) / 2, (H - ih * k) / 2, iw * k, ih * k), img);
        CGContextRelease(c);
        CVPixelBufferUnlockBaseAddress(pb, 0);
        [ad appendPixelBuffer:pb withPresentationTime:CMTimeMake(f, FPS)];
        CVPixelBufferRelease(pb);
      }
    }
    [in markAsFinished];
    dispatch_semaphore_t s = dispatch_semaphore_create(0);
    [w finishWritingWithCompletionHandler:^{ dispatch_semaphore_signal(s); }];
    dispatch_semaphore_wait(s, DISPATCH_TIME_FOREVER);
    if (w.status != AVAssetWriterStatusCompleted) { fprintf(stderr, "%s\n", w.error.description.UTF8String); return 1; }
  }
  return 0;
}
