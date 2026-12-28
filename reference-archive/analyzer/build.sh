#!/bin/bash
# 영상 분석기를 이 Mac에서 쓸 수 있게 만든다 (몇 초 걸림)
set -e
cd "$(dirname "$0")"
clang -O2 -fobjc-arc -framework Foundation -framework AppKit -framework AVFoundation \
  -framework CoreMedia -framework CoreVideo -framework CoreGraphics -framework ImageIO -framework Vision -framework SoundAnalysis \
  analyzer.m -o analyzer
