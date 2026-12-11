#include "memory.h"

// Adapted from memory.cpp (MIT, see ../LICENSE): find_pattern() and
// find_module() are stubbed out -- QuarmCharExporter never pattern-scans (every
// address is a hard-coded TAKP address like the client's own tables), and dropping
// them removes the psapi/toolhelp dependencies from this file.

namespace mem {
uint64_t find_pattern(HMODULE module, const char *pattern) {
  (void)module;
  (void)pattern;
  return 0;
}

HMODULE find_module(std::string regex_str) {
  (void)regex_str;
  return nullptr;
}

std::unordered_map<PVOID, mem_protect> protections;

int instruction_to_absolute_address(int instruction_address)  // assumes 32 bit
{
  int end_of_instruction = instruction_address + 0x5;
  unprotect_memory((PVOID)instruction_address, 5);
  BYTE instruction = *(BYTE *)instruction_address;
  int r = 0;
  if (instruction == 0xE8 || instruction == 0xE9)
    r = (*(int *)(instruction_address + 0x1)) + end_of_instruction;
  else if (instruction == 0xFF) {
    r = (*(int *)(instruction_address + 0x2));
    r = *(int *)r;
  }
  reset_memory_protection((PVOID)instruction_address);
  return r;
}

void unprotect_memory(PVOID target, size_t size) {
  protections[target].size = size;
  VirtualProtect((PVOID *)target, size, PAGE_EXECUTE_READWRITE, &protections[target].orig);
}

void reset_memory_protection(PVOID target) {
  if (protections[target].size) {
    VirtualProtect((PVOID *)target, protections[target].size, protections[target].orig, nullptr);
    FlushInstructionCache(GetCurrentProcess(), (PVOID *)target, protections[target].size);
  }
}

void set(int target, int val, int size, BYTE *buffer) {
  DWORD oldprotect;
  VirtualProtect((PVOID *)target, size, PAGE_EXECUTE_READWRITE, &oldprotect);
  if (buffer) memcpy(buffer, (void *)target, size);
  memset((void *)target, val, size);
  VirtualProtect((PVOID *)target, size, oldprotect, &oldprotect);
  FlushInstructionCache(GetCurrentProcess(), (PVOID *)target, size);
}

void copy(int target, int source, int size, BYTE *buffer) {
  DWORD oldprotect;
  VirtualProtect((PVOID *)target, size, PAGE_EXECUTE_READWRITE, &oldprotect);
  if (buffer) memcpy((void *)buffer, (const void *)target, size);
  memcpy((void *)target, (const void *)source, size);
  VirtualProtect((PVOID *)target, size, oldprotect, &oldprotect);
  FlushInstructionCache(GetCurrentProcess(), (PVOID *)target, size);
}

void copy(int target, BYTE *source, int size, BYTE *buffer) {
  DWORD oldprotect;
  VirtualProtect((PVOID *)target, size, PAGE_EXECUTE_READWRITE, &oldprotect);
  if (buffer) memcpy((void *)buffer, (const void *)target, size);
  memcpy((void *)target, (const void *)source, size);
  VirtualProtect((PVOID *)target, size, oldprotect, &oldprotect);
  FlushInstructionCache(GetCurrentProcess(), (PVOID *)target, size);
}

void get(int target, int size, BYTE *buffer) {
  if (!buffer) return;
  DWORD oldprotect;
  VirtualProtect((PVOID *)target, size, PAGE_EXECUTE_READWRITE, &oldprotect);
  memcpy((void *)buffer, (const void *)target, size);
  VirtualProtect((PVOID *)target, size, oldprotect, &oldprotect);
}
}  // namespace mem