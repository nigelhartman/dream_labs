#!/usr/bin/env python3
"""Minimal ELF64 section lister + dumper (no readelf needed).
Usage: python3 elf_sections.py lib.so [sectionName ...]
Prints all sections, then hexdump/ascii of the named ones (e.g. .snap.permissions),
and the exported dynamic symbols (.dynsym, defined + GLOBAL)."""
import struct, sys

def main(path, want):
    d = open(path, 'rb').read()
    if d[:4] != b'\x7fELF':
        print('not ELF'); return
    machine = struct.unpack_from('<H', d, 18)[0]
    shoff = struct.unpack_from('<Q', d, 0x28)[0]
    shentsize, shnum, shstrndx = struct.unpack_from('<HHH', d, 0x3A)
    secs = []
    for i in range(shnum):
        o = shoff + i * shentsize
        name, typ, flags, addr, off, size, link, info, align, entsize = struct.unpack_from('<IIQQQQIIQQ', d, o)
        secs.append([name, typ, off, size, link, entsize])
    so = secs[shstrndx][2]
    def nm(tab_off, n):
        e = d.index(b'\0', tab_off + n); return d[tab_off + n:e].decode()
    print(f'machine=0x{machine:x} (0xb7=aarch64) sections={shnum}')
    named = {}
    for s in secs:
        n = nm(so, s[0]); named[n] = s
        print(f'  {n:24s} type={s[1]:<10d} size={s[3]}')
    for w in want:
        if w not in named:
            print(f'[{w}] MISSING'); continue
        s = named[w]; blob = d[s[2]:s[2] + s[3]]
        print(f'[{w}] {len(blob)} bytes')
        for i in range(0, len(blob), 16):
            ch = blob[i:i + 16]
            print(f'  {i:04x} {ch.hex(" "):48s} {"".join(chr(c) if 32 <= c < 127 else "." for c in ch)}')
    if '.dynsym' in named:
        s = named['.dynsym']; strt = secs[s[4]][2]
        exp = []
        for i in range(s[3] // 24):
            st_name, st_info, st_other, st_shndx, st_value, st_size = struct.unpack_from('<IBBHQQ', d, s[2] + i * 24)
            if st_shndx != 0 and (st_info >> 4) == 1 and st_name:
                exp.append(nm(strt, st_name))
        print('exported:', ', '.join(x for x in exp if 'CoreJs' in x) or '(none CoreJs*)', f'(+{len(exp)} total)')
        und = []
        for i in range(s[3] // 24):
            st_name, st_info, st_other, st_shndx, st_value, st_size = struct.unpack_from('<IBBHQQ', d, s[2] + i * 24)
            if st_shndx == 0 and st_name:
                und.append(nm(strt, st_name))
        print('undefined (imports):', ', '.join(x for x in und if x.startswith('Specs') or 'specs' in x.lower()) or '(no Specs* imports)')
    if '.dynamic' in named:
        s = named['.dynamic']; strt = secs[s[4]][2]
        for i in range(s[3] // 16):
            tag, val = struct.unpack_from('<qQ', d, s[2] + i * 16)
            if tag == 1: print('NEEDED', nm(strt, val))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
