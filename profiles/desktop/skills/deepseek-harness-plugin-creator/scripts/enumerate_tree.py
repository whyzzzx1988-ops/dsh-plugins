#!/usr/bin/python3

import ctypes
import json
import os
import stat
import sys
from ctypes import wintypes


MAX_DEPTH = 64
MAX_DIRECTORY_ENTRIES = 10_000
MAX_TREE_ENTRIES = 100_000
ALWAYS_SKIP = {'.git', 'node_modules'}


# --- Windows compatibility -------------------------------------------------
# Node's BigIntStats (via libuv) and Python's os.stat agree on ino/mode/nlink/
# size/mtime, but differ on two fields:
#   * dev     - Node reports the 32-bit volume serial; Python 3.12+ reports a
#               64-bit value whose low 32 bits are exactly that volume serial.
#   * ctimeNs - Node reports the NTFS "change time"; Python reports creation
#               time (== st_birthtime).  A modified file therefore never
#               matches until we read the real change time.
# The comparison in the JS scripts is a strict string equality, so we emit
# Node-compatible values on Windows.  POSIX behaviour is untouched.

_IS_WINDOWS = os.name == 'nt'
_FILE_READ_ATTRIBUTES = 0x0080
_FILE_ATTRIBUTE_READONLY = 0x0001
_FILE_SHARE_ALL = 0x0001 | 0x0002 | 0x0004
_OPEN_EXISTING = 3
_FILE_FLAG_BACKUP_SEMANTICS = 0x02000000
_FILE_FLAG_OPEN_REPARSE_POINT = 0x00200000
_FileBasicInfo = 0
_EPOCH_DELTA_100NS = 116444736000000000  # 1601-01-01 -> 1970-01-01


class _FILE_BASIC_INFO(ctypes.Structure):
    _fields_ = [
        ('CreationTime', ctypes.c_longlong),
        ('LastAccessTime', ctypes.c_longlong),
        ('LastWriteTime', ctypes.c_longlong),
        ('ChangeTime', ctypes.c_longlong),
        ('FileAttributes', wintypes.DWORD),
    ]


def _load_kernel32():
    if not _IS_WINDOWS:
        return None
    try:
        kernel32 = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel32.CreateFileW.restype = wintypes.HANDLE
        kernel32.CreateFileW.argtypes = [
            wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, wintypes.LPVOID,
            wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE,
        ]
        kernel32.GetFileInformationByHandleEx.restype = wintypes.BOOL
        kernel32.GetFileInformationByHandleEx.argtypes = [
            wintypes.HANDLE, ctypes.c_int, wintypes.LPVOID, wintypes.DWORD,
        ]
        kernel32.CloseHandle.restype = wintypes.BOOL
        kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel32.GetFileAttributesW.restype = wintypes.DWORD
        kernel32.GetFileAttributesW.argtypes = [wintypes.LPCWSTR]
        return kernel32
    except (AttributeError, OSError):
        return None


_KERNEL32 = _load_kernel32()
_INVALID_HANDLE = ctypes.c_void_p(-1).value


def windows_change_time_ns(path):
    if _KERNEL32 is None or path is None:
        return None
    handle = _KERNEL32.CreateFileW(
        os.fspath(path),
        _FILE_READ_ATTRIBUTES,
        _FILE_SHARE_ALL,
        None,
        _OPEN_EXISTING,
        _FILE_FLAG_BACKUP_SEMANTICS | _FILE_FLAG_OPEN_REPARSE_POINT,
        None,
    )
    if handle is None or handle == _INVALID_HANDLE:
        return None
    try:
        info = _FILE_BASIC_INFO()
        if not _KERNEL32.GetFileInformationByHandleEx(
            handle, _FileBasicInfo, ctypes.byref(info), ctypes.sizeof(info)
        ):
            return None
        return (info.ChangeTime - _EPOCH_DELTA_100NS) * 100
    finally:
        _KERNEL32.CloseHandle(handle)


def windows_normalized_mode(st, path):
    """Node/libuv reports permission bits as 0666 (0444 when read-only) on
    Windows regardless of entry type, while Python reports 0777 for
    directories and symlinks and 0666 for regular files.  Normalise to the
    Node value so the strict string comparison in the JS scripts holds."""
    if not _IS_WINDOWS or path is None or _KERNEL32 is None:
        return st.st_mode
    attributes = _KERNEL32.GetFileAttributesW(os.fspath(path))
    if attributes == 0xFFFFFFFF:
        return st.st_mode
    permissions = 0o444 if attributes & _FILE_ATTRIBUTE_READONLY else 0o666
    return stat.S_IFMT(st.st_mode) | permissions


def snapshot(value, path=None):
    change_ns = windows_change_time_ns(path) if _IS_WINDOWS else None
    dev = value.st_dev
    if _IS_WINDOWS:
        dev &= 0xFFFFFFFF
    return {
        'dev': str(dev),
        'ino': str(value.st_ino),
        'mode': str(windows_normalized_mode(value, path)),
        'nlink': str(value.st_nlink),
        # Node/libuv reports size 0 for directories on Windows; Python reports
        # the on-disk directory record size (typically 4096).  Align to Node.
        'size': '0' if (_IS_WINDOWS and stat.S_ISDIR(value.st_mode)) else str(value.st_size),
        'mtimeNs': str(value.st_mtime_ns),
        'ctimeNs': str(value.st_ctime_ns if change_ns is None else change_ns),
    }


def safe_name(value):
    if value in {'.', '..'}:
        return False
    return not any(ord(char) < 32 or ord(char) == 127 or 0xD800 <= ord(char) <= 0xDFFF for char in value)


def relative_path(current, name=None):
    parts = [] if current in {'', '.'} else current.removeprefix('./').split(os.sep)
    if name is not None:
        parts.append(name)
    return '/'.join(parts)


def fail_walk(error):
    raise error


def enumerate_tree(root, include_dist):
    directories = []
    entries = []
    total_entries = [0]

    def add_child(current_rel, name, st, abs_path):
        total_entries[0] += 1
        if total_entries[0] > MAX_TREE_ENTRIES:
            raise RuntimeError('tree-size')
        path = relative_path(current_rel, name)
        if stat.S_ISLNK(st.st_mode):
            entries.append({'path': path, 'kind': 'symlink', 'snapshot': snapshot(st, abs_path)})
            return None
        if stat.S_ISDIR(st.st_mode):
            if name in ALWAYS_SKIP or (name == 'dist' and not include_dist):
                entries.append({'path': path, 'kind': 'skipped-directory', 'snapshot': snapshot(st, abs_path)})
                return None
            return 'dir'
        if stat.S_ISREG(st.st_mode):
            return 'file'
        entries.append({'path': path, 'kind': 'special', 'snapshot': snapshot(st, abs_path)})
        return None

    def walk(current_abs, current_rel, depth):
        if depth > MAX_DEPTH:
            raise RuntimeError('depth')
        dirnames = []
        filenames = []
        try:
            with os.scandir(current_abs) as it:
                for entry in it:
                    name = entry.name
                    if not safe_name(name):
                        raise RuntimeError('unsafe-name')
                    abs_child = os.path.join(current_abs, name)
                    try:
                        st = entry.stat(follow_symlinks=False)
                    except OSError as error:
                        fail_walk(error)
                    result = add_child(current_rel, name, st, abs_child)
                    if result == 'dir':
                        dirnames.append(name)
                    elif result == 'file':
                        filenames.append(name)
        except OSError as error:
            fail_walk(error)

        try:
            st = os.stat(current_abs, follow_symlinks=False)
        except OSError as error:
            fail_walk(error)
        directories.append({'path': current_rel, 'snapshot': snapshot(st, current_abs)})

        if len(dirnames) + len(filenames) > MAX_DIRECTORY_ENTRIES:
            raise RuntimeError('directory-size')

        dirnames.sort()
        filenames.sort()

        for name in dirnames:
            walk(os.path.join(current_abs, name), relative_path(current_rel, name), depth + 1)

        for name in filenames:
            abs_child = os.path.join(current_abs, name)
            try:
                st = os.stat(abs_child, follow_symlinks=False)
            except OSError as error:
                fail_walk(error)
            path = relative_path(current_rel, name)
            if stat.S_ISLNK(st.st_mode):
                kind = 'symlink'
            elif stat.S_ISREG(st.st_mode):
                if st.st_nlink != 1:
                    raise RuntimeError('hardlink')
                kind = 'file'
            else:
                kind = 'special'
            entries.append({'path': path, 'kind': kind, 'snapshot': snapshot(st, abs_child)})

    walk(root, '', 0)

    directories.sort(key=lambda item: item['path'])
    entries.sort(key=lambda item: item['path'])
    return {'directories': directories, 'entries': entries}


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in {'0', '1'}:
        raise RuntimeError('arguments')
    result = enumerate_tree(sys.argv[1], sys.argv[2] == '1')
    json.dump(result, sys.stdout, ensure_ascii=True, separators=(',', ':'))


try:
    main()
except Exception:
    sys.exit(1)
