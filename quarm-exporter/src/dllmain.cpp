// QuarmCharExporter entry point. Ripped from dllmain.cpp (MIT, see
// ../LICENSE) with one deliberate difference: The original client mod defers init by patching the
// loadOptions() call site, which would block that mod from initializing if
// this .asi happens to load first (its attach handler bails when that call
// site is already patched). QuarmCharExporter instead installs plain detours from a
// worker thread, so it coexists with other TAKP mods in either load order.
#include <windows.h>

#include <atomic>

#include "client.h"
#include "export.h"

namespace {
DWORD WINAPI QuarmCharExporterInitThread(LPVOID) {
  // Pin ourselves like other TAKP mods do: the Miles loader can otherwise unload ASIs
  // between login cycles, leaving dangling detour trampolines.
  HMODULE pinned = nullptr;
  GetModuleHandleExA(GET_MODULE_HANDLE_EX_FLAG_PIN | GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS,
                     reinterpret_cast<LPCSTR>(&QuarmCharExporter::InstallHooks), &pinned);
  (void)pinned;

  // Wait briefly for the TAKP exe image / other mods' early init to settle,
  // then install. The detour installer chains correctly if another mod's
  // InterpretCommand/AddOutputText hooks are already in place.
  for (int i = 0; i < 100; ++i) {
    if (*reinterpret_cast<BYTE *>(QuarmCharExporter::Client::kFnInterpretCmd) != 0 &&
        *reinterpret_cast<BYTE *>(QuarmCharExporter::Client::kFnAddOutputText) != 0 &&
        *reinterpret_cast<BYTE *>(QuarmCharExporter::Client::kFnDrawWindows) != 0)
      break;
    Sleep(100);
  }
  QuarmCharExporter::InstallHooks();
  return 0;
}
}  // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD ul_reason_for_call, LPVOID lpReserved) {
  (void)hModule;
  (void)lpReserved;
  switch (ul_reason_for_call) {
    case DLL_PROCESS_ATTACH: {
      static std::atomic<bool> thread_started{false};
      if (thread_started.exchange(true)) break;
      if (HANDLE thread = CreateThread(nullptr, 0, QuarmCharExporterInitThread, nullptr, 0, nullptr)) CloseHandle(thread);
      break;
    }
    case DLL_PROCESS_DETACH:
      break;  // Pinned: not unloaded until the process terminates (same approach as other TAKP mods).
    default:
      break;
  }
  return TRUE;
}
