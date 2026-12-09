# Host (macOS) build of the detector test. No SpecsNDK needed.
#   cmake -S BallTrackModule/test -B BallTrackModule/test/build -DCMAKE_BUILD_TYPE=Release
#   cmake --build BallTrackModule/test/build && BallTrackModule/test/build/test_detector
# Equivalent one-liner: c++ -std=c++17 -O2 -I.. test_detector.cpp ../detector.cpp -o test_detector
cmake_minimum_required(VERSION 3.20)
project(BallTrackDetectorTest CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()
add_executable(test_detector test_detector.cpp ../detector.cpp)
target_include_directories(test_detector PRIVATE ..)
target_compile_options(test_detector PRIVATE -Wall -Wextra)
enable_testing()
add_test(NAME detector COMMAND test_detector)
