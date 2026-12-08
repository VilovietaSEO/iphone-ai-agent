#!/usr/bin/env python3
"""Manage this assistant's entries in the owner-only credential ENV."""
import argparse
import fcntl
import getpass
import json
import os
import re
import stat
import sys
import tempfile
import warnings
from pathlib import Path

PREFIX = "EXECUTIVE_TEXT__"
NAME = re.compile(r"[A-Z][A-Z0-9_]{1,63}")
LIMIT = 1024 * 1024


def read_env(path):
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    except FileNotFoundError:
        return "", {}
    with os.fdopen(fd, encoding="utf-8") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077 or info.st_size > LIMIT:
            raise ValueError()
        text = stream.read(LIMIT + 1)
    if len(text.encode()) > LIMIT:
        raise ValueError()
    entries = {}
    for line in text.splitlines():
        match = re.fullmatch(r"\s*EXECUTIVE_TEXT__([A-Z][A-Z0-9_]{1,63})=(.*)", line)
        if not match:
            continue
        name, value = match.groups()
        if name in entries:
            raise ValueError()
        decoded = json.loads(value) if value.startswith('"') else value
        if not isinstance(decoded, str):
            raise ValueError()
        entries[name] = decoded
    return text, entries


def update(path, name, value, *, intake=False, replace=False):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    info = path.parent.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError()
    lock = os.open(str(path) + ".lock", os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    with os.fdopen(lock, "r+") as lease:
        info = os.fstat(lease.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
            raise ValueError()
        fcntl.flock(lease, fcntl.LOCK_EX)
        text, entries = read_env(path)
        if intake and name in entries:
            if entries[name] == value:
                return
            if not replace:
                raise ValueError()
        if value is None and name not in entries:
            print("No credential is saved under that name in the owner ENV.")
            return
        prefix = PREFIX + name + "="
        lines = [line for line in text.splitlines() if not line.lstrip().startswith(prefix)]
        if value is not None:
            lines.append(prefix + json.dumps(value, ensure_ascii=True))
        content = "\n".join(lines) + "\n"
        if len(content.encode()) > LIMIT:
            raise ValueError()
        fd, temporary = tempfile.mkstemp(dir=path.parent, prefix=".credentials-")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as output:
                output.write(content)
                output.flush()
                os.fsync(output.fileno())
            os.replace(temporary, path)
        finally:
            if os.path.exists(temporary):
                os.unlink(temporary)
        _, after = read_env(path)
        if after.get(name) != value:
            raise ValueError()
        if intake:
            return
        print(("Removed " if value is None else "Updated " if name in entries else "Saved ") + name + ". Restart the agent to load the change.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["list", "set", "remove", "intake"])
    parser.add_argument("name", nargs="?")
    parser.add_argument("--replace", action="store_true")
    args = parser.parse_args()
    path = Path(os.environ.get("EA_CREDENTIALS_ENV") or os.environ.get("CREDENTIALS_ENV_FILE") or Path.home() / ".config/aa-personal-assistant/credentials.env").expanduser()
    if args.action == "list" and not args.name:
        _, entries = read_env(path)
        print("\n".join(sorted(name for name, value in entries.items() if value)) or "No iPhone Agent credentials are saved in the owner ENV.")
        return
    if not args.name or not NAME.fullmatch(args.name) or args.action == "list":
        parser.error("Use a credential name of 2 to 64 capital letters, digits, or underscores, starting with a letter.")
    if args.action == "intake":
        if sys.stdin.isatty():
            raise ValueError()
        value = sys.stdin.read(4001)
        if not value or len(value) > 4000 or re.search(r"[\s\x00-\x1f\x7f]", value) or "://" in value:
            raise ValueError()
        update(path, args.name, value, intake=True, replace=args.replace)
        return
    if not sys.stdin.isatty():
        parser.error("Open a private terminal to enter or remove a credential.")
    if args.action == "remove":
        if input(f"Type {args.name} to remove it: ") == args.name:
            update(path, args.name, None)
        return
    warnings.simplefilter("error", getpass.GetPassWarning)
    value = getpass.getpass(f"Value for {args.name} (hidden): ")
    if not value or len(value) > 4000:
        parser.error("Enter a value of 1 to 4000 characters.")
    update(path, args.name, value)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, getpass.GetPassWarning):
        sys.exit("Could not verify the credential operation. Check the owner ENV’s permissions and try again from a private terminal.")
    except (KeyboardInterrupt, EOFError):
        sys.exit("Cancelled.")
