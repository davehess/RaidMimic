cmake_minimum_required(VERSION 3.20)
project(QuarmCharExporter CXX)

# QuarmChar-Exporter: standalone TAKP .asi ripping the TAKP client codebase's /outputfile quarmy
# export behind a `#export` chat command, extended with all keys, all skills,
# all AAs, all currency, and server flags via Quarm's `#flags` command.
#
# Windows (MSVC, produces QuarmChar-Exporter.asi):
#   cmake -S . -B build-win -G "Visual Studio 17 2022" -A Win32
#   cmake --build build-win --config Release
# MinGW-w64 i686 (used for the prebuilt in releases/):
#   cmake -S . -B build -DCMAKE_TOOLCHAIN_FILE=/path/to/mingw32-toolchain.cmake
#   cmake --build build

option(QUARMCHAR_EXPORTER_BUILD_TESTS "Build host unit tests for the pure helpers" ON)

add_library(QuarmCharExporter SHARED
    src/dllmain.cpp
    src/diagnostics.cpp
    src/export.cpp
    src/client.cpp
    src/hook_wrapper.cpp
    src/memory.cpp
    src/string_util.cpp
    src/upload.cpp
)
target_include_directories(QuarmCharExporter PRIVATE src)
target_compile_features(QuarmCharExporter PRIVATE cxx_std_20)
set_target_properties(QuarmCharExporter PROPERTIES
    OUTPUT_NAME "QuarmChar-Exporter"
    SUFFIX ".asi"
    PREFIX ""
)

if(MSVC)
    # Match the original TAKP mod build: static runtime (/MT), Win32.
    set_property(TARGET QuarmCharExporter PROPERTY MSVC_RUNTIME_LIBRARY "MultiThreaded")
    target_link_libraries(QuarmCharExporter PRIVATE wininet)
else()
    # MinGW: static libstdc++/libgcc so the .asi does not depend on a GCC
    # runtime install, no auto-exported symbols, stripped binary.
    target_link_options(QuarmCharExporter PRIVATE
        -static-libgcc -static-libstdc++
        -Wl,--exclude-all-symbols -s)
    target_link_libraries(QuarmCharExporter PRIVATE wininet)
endif()

if(QUARMCHAR_EXPORTER_BUILD_TESTS)
    enable_testing()
    add_executable(quarmchar_exporter_util_tests tests/test_export_util.cpp)
    target_include_directories(quarmchar_exporter_util_tests PRIVATE src)
    target_compile_features(quarmchar_exporter_util_tests PRIVATE cxx_std_20)
    # Pure-stdlib tests: runnable on the build host. Under a MinGW cross build
    # they are a Win32 exe (run via Wine); CI registers them only natively.
    if(NOT CMAKE_CROSSCOMPILING)
        add_test(NAME quarmchar_exporter_util COMMAND quarmchar_exporter_util_tests)
    endif()
endif()
