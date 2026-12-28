#!/usr/bin/env python3
"""PreToolUse hook on Bash: refuse a `gh pr create` (or `new`) that would open a pull request ready for review.

The command arrives as JSON on stdin. Exit 2 refuses it and stderr says what to run instead; exit 0 passes it. It runs
on every Bash call, so input it cannot read is refused only when that input names a creation.

Known limits, not refused: `gh api`, a `gh alias`, a script that runs `gh` itself, the GitHub web page, and lines a
quoted `<<X` hides up to a line that is `X`. Refused though it creates nothing: an unquoted `echo gh pr create`.
"""

import json
import re
import shlex
import sys
from pathlib import PurePosixPath

CREATION = re.compile(r"\bpr\s+(create|new)\b")
# What gh's flag parser (pflag) reads as true. Anything else after `=` is a refusal.
TRUE = {"1", "t", "T", "TRUE", "true", "True"}
# Flags of `gh pr create` that take a value, so the next word, or the rest of a short cluster, is not a flag.
VALUE_LONG = {
    "--title",
    "--body",
    "--body-file",
    "--base",
    "--head",
    "--assignee",
    "--label",
    "--milestone",
    "--project",
    "--reviewer",
    "--template",
    "--recover",
    "--repo",
}
VALUE_SHORT = set("tbFBHalmprTR")
SHELLS = {"bash", "sh", "zsh", "dash"}
HEREDOC = re.compile(r"(?<!<)<<-?\s*\\?(['\"]?)([\w.-]+)\1")


def without_heredocs(command: str) -> str:
    """The command without its here-document bodies: they are data, and hold no flag or command of this line."""
    lines = command.split("\n")
    kept, index = [], 0
    while index < len(lines):
        line = lines[index]
        kept.append(line)
        index += 1
        for _, word in HEREDOC.findall(line):
            end = next((at for at in range(index, len(lines)) if lines[at].strip() == word), None)
            if end is not None:
                index = end + 1
    return "\n".join(kept)


def closing(command: str, start: int, end: str) -> int:
    """Where the substitution opened before `start` ends. Raises ValueError when it never does."""
    depth, quote, index = 1, "", start
    while index < len(command):
        char = command[index]
        if char == "\\" and quote != "'":
            index += 2
            continue
        if quote:
            quote = "" if char == quote else quote
        elif char == end:
            depth -= 1
            if depth == 0:
                return index
        elif char in "'\"":
            quote = char
        elif char == "(" and end == ")":
            depth += 1
        index += 1
    raise ValueError("a substitution is not closed")


def split_commands(command: str) -> tuple[str, list[str]]:
    """The command on one line, `;` between its commands and comments gone, with each substitution taken out.

    A substitution is a command of its own. Single quotes make `$(` and a backtick plain text.
    """
    out, inner, quote, index = [], [], "", 0
    while index < len(command):
        char = command[index]
        if char == "\\" and quote != "'":
            pair = command[index : index + 2]
            out.append(" " if pair == "\\\n" else pair)
            index += 2
            continue
        if quote != "'" and (char == "`" or command.startswith("$(", index)):
            start, end = (index + 1, "`") if char == "`" else (index + 2, ")")
            stop = closing(command, start, end)
            inner.append(command[start:stop])
            out.append("_")
            index = stop + 1
            continue
        if quote:
            quote = "" if char == quote else quote
        elif char in "'\"":
            quote = char
        elif char == "\n":
            char = " ; "
        elif char == "#" and (index == 0 or command[index - 1] in " \t\n;&|("):
            stop = command.find("\n", index)
            index = len(command) if stop < 0 else stop
            continue
        out.append(char)
        index += 1
    return "".join(out), inner


def segments(line: str) -> list[list[str]]:
    """The words of each simple command. Raises ValueError on an unbalanced quote."""
    lexer = shlex.shlex(line, posix=True, punctuation_chars=True)
    lexer.whitespace_split = True
    lexer.commenters = ""
    found: list[list[str]] = [[]]
    for token in lexer:
        if token and set(token) <= set(";&|()"):
            found.append([])
        else:
            found[-1].append(token)
    return found


def is_draft(flags: list[str]) -> bool:
    """Whether the arguments of `create` leave the draft flag true. The last occurrence wins."""
    draft, index = False, 0
    while index < len(flags):
        word = flags[index]
        index += 1
        if word == "--":
            break
        if word.startswith("--"):
            name, equals, value = word.partition("=")
            if name == "--draft":
                draft = value in TRUE if equals else True
            elif name == "--help":
                return True
            elif name in VALUE_LONG and not equals:
                index += 1
        elif word.startswith("-") and len(word) > 1:
            for at, letter in enumerate(word[1:], start=1):
                rest = word[at + 1 :]
                if letter == "d":
                    draft = rest[1:] in TRUE if rest.startswith("=") else True
                elif letter == "h":
                    return True
                if rest.startswith("="):
                    break
                if letter in VALUE_SHORT:
                    index += 0 if rest else 1
                    break
    return draft


def creation_flags(words: list[str]) -> list[str] | None:
    """The arguments after `gh ... pr ... create`, or None when this command creates no pull request."""
    for start, word in enumerate(words):
        if PurePosixPath(word).name != "gh":
            continue
        subcommand: list[str] = []
        index = start + 1
        while index < len(words) and len(subcommand) < 2:
            if words[index] in ("-R", "--repo"):
                index += 1
            elif not words[index].startswith("-"):
                subcommand.append(words[index])
            index += 1
        if len(subcommand) == 2 and subcommand[0] == "pr" and subcommand[1] in ("create", "new"):
            return words[index:]
    return None


def opens_ready(command: str) -> bool:
    """Whether the command, or a command inside it, would open a pull request that is not a draft."""
    line, inner = split_commands(without_heredocs(command))
    for words in segments(line):
        flags = creation_flags(words)
        if flags is not None and not is_draft(flags):
            return True
        names = [PurePosixPath(word).name for word in words]
        for at, word in enumerate(words):
            # A string another shell will run: `bash -c '...'`, `eval "..."`, or `ssh host '...'`.
            if (
                (at >= 1 and re.fullmatch(r"-[a-z]*c", words[at - 1]) and SHELLS.intersection(names[:at]))
                or "eval" in names[:at]
                or ("ssh" in names[:at] and " " in word)
            ):
                inner.append(word)
    return any(opens_ready(text) for text in inner if text != command)


def asked_for(command: str) -> str:
    """The command to run instead, or the change to make when its words cannot be placed."""
    stripped = re.sub(r"\s(--draft|-d)=\S*", "", command)
    drafted, count = CREATION.subn(r"pr \1 --draft", stripped, count=1)
    if count and not opens_ready_safely(drafted):
        return f"Run: {drafted}"
    return "To open it as a draft, add --draft to its `gh pr create` itself."


def opens_ready_safely(command: str) -> bool:
    """Whether the command opens a ready pull request; a command that cannot be read does not."""
    try:
        return opens_ready(command)
    except ValueError:
        return True


def main() -> int:
    """Judge the tool call on stdin: 2 refuses it, 0 passes it."""
    raw = sys.stdin.read()
    try:
        command = json.loads(raw)["tool_input"]["command"]
        if not isinstance(command, str):
            raise ValueError("the command is not text")
        refused = opens_ready(command)
    except Exception as error:  # noqa: BLE001 - a hook that crashes must not pass a creation
        if not CREATION.search(raw):
            return 0
        print(
            f"requireDraftPr could not read this command ({error}). Open the pull request with a plain "
            "`gh pr create --draft`.",
            file=sys.stderr,
        )
        return 2
    if not refused:
        return 0
    print(f"requireDraftPr: every pull request opens as a draft. {asked_for(command)}", file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
