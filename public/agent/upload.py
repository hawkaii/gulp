#!/usr/bin/env python3
"""Gulp agent helper: find the newest coding-session transcript, sum its tokens, upload totals, print a share link.

Token totals, per-prompt token counts and user prompt text are sent for the simulation.
Tool output, file attachments and assistant replies stay on this machine.
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request

DEFAULT_ENDPOINT = "https://gulp.gradientdescent.wiki"
PROVIDERS = ("claude-code", "codex", "opencode")
MAX_PROMPT_CHARS = 1000


def num(value) -> int:
    if isinstance(value, bool):
        return 0
    if isinstance(value, (int, float)) and value == value:
        return max(0, int(value))
    return 0


def extract_prompt(value) -> str:
    if isinstance(value, str):
        return value
    if isinstance(value, list):
        chunks = []
        for part in value:
            if isinstance(part, str):
                chunks.append(part)
            elif isinstance(part, dict):
                text = part.get("text")
                if isinstance(text, str) and part.get("type") != "tool_result":
                    chunks.append(text)
        return "\n".join(chunks)
    if isinstance(value, dict):
        if isinstance(value.get("text"), str):
            return value["text"]
        if isinstance(value.get("message"), str):
            return value["message"]
    return ""


def pick_model(counts: dict, last_model: str) -> str:
    best = ""
    best_count = 0
    for name, count in counts.items():
        if count > best_count:
            best = name
            best_count = count
    return best or last_model


def clean_prompt(text: str) -> str:
    cleaned = text.replace("\r", "").strip()
    if len(cleaned) > MAX_PROMPT_CHARS:
        return cleaned[: MAX_PROMPT_CHARS - 1] + "…"
    return cleaned


def new_event() -> dict:
    return {"freshInput": 0, "cacheRead": 0, "cacheWrite": 0, "output": 0, "thinking": 0}


def event_total(event: dict) -> int:
    return sum(num(event.get(k)) for k in ("freshInput", "cacheRead", "cacheWrite", "output", "thinking"))


def add_event(target: dict, delta: dict) -> None:
    for key in ("freshInput", "cacheRead", "cacheWrite", "output", "thinking"):
        target[key] = num(target.get(key)) + num(delta.get(key))


def condense(events: list, max_events: int = 400) -> list:
    kept = [e for e in events if event_total(e) > 0]
    if len(kept) <= max_events:
        return kept
    merged = [new_event() for _ in range(max_events)]
    for index, event in enumerate(kept):
        bucket = min(max_events - 1, int(index / len(kept) * max_events))
        add_event(merged[bucket], event)
        if event.get("prompt"):
            existing = merged[bucket].get("prompt")
            combined = f"{existing}\n{event['prompt']}" if existing else str(event["prompt"])
            merged[bucket]["prompt"] = clean_prompt(combined)
    return [e for e in merged if event_total(e) > 0]


def detect_provider(text: str):
    trimmed = text.strip()
    if not trimmed:
        return None
    try:
        whole = json.loads(trimmed)
        if isinstance(whole, dict) and isinstance(whole.get("messages"), list):
            return "opencode"
    except Exception:
        pass
    claude = False
    codex = False
    for raw in trimmed.splitlines()[:80]:
        line = raw.strip()
        if not line:
            continue
        try:
            row = json.loads(line)
        except Exception:
            continue
        if not isinstance(row, dict):
            continue
        t = row.get("type")
        payload = row.get("payload")
        if t in ("session_meta", "turn_context", "response_item"):
            codex = True
        if t == "event_msg" and isinstance(payload, dict):
            if payload.get("type") in ("token_count", "user_message", "turn_aborted"):
                codex = True
        if t in ("assistant", "user", "summary", "system") and (
            row.get("message") or row.get("uuid") or row.get("sessionId")
        ):
            claude = True
    if codex:
        return "codex"
    if claude:
        return "claude-code"
    return None


def parse_claude(text: str) -> dict:
    events = []
    current = new_event()
    seen_assistant = set()
    seen_prompts = set()
    prompts = 0
    model = ""
    model_counts = {}

    def flush():
        nonlocal current
        if event_total(current) > 0:
            events.append(current)
        current = new_event()

    for index, raw in enumerate(text.splitlines()):
        raw = raw.strip()
        if not raw:
            continue
        try:
            entry = json.loads(raw)
        except Exception:
            continue
        if not isinstance(entry, dict):
            continue
        if entry.get("type") == "user":
            message = entry.get("message") or {}
            if isinstance(message, dict) and message.get("role") == "user":
                content = message.get("content")
                is_tool = (
                    isinstance(content, list)
                    and len(content) > 0
                    and all(isinstance(p, dict) and p.get("type") == "tool_result" for p in content)
                )
                if entry.get("isMeta") is not True and not is_tool:
                    key = str(entry.get("uuid") or entry.get("parentUuid") or index)
                    if key not in seen_prompts:
                        seen_prompts.add(key)
                        prompts += 1
                        flush()
                        prompt = clean_prompt(extract_prompt(content))
                        if prompt:
                            current["prompt"] = prompt
        if entry.get("type") == "assistant":
            message = entry.get("message") or {}
            if not isinstance(message, dict):
                continue
            usage = message.get("usage")
            if not isinstance(usage, dict):
                continue
            key = str(message.get("id") or entry.get("requestId") or entry.get("uuid") or index)
            if key in seen_assistant:
                continue
            seen_assistant.add(key)
            if message.get("model"):
                model = str(message.get("model"))
                model_counts[model] = model_counts.get(model, 0) + 1
            current["freshInput"] += num(usage.get("input_tokens"))
            current["cacheRead"] += num(usage.get("cache_read_input_tokens"))
            current["cacheWrite"] += num(usage.get("cache_creation_input_tokens"))
            current["output"] += num(usage.get("output_tokens"))
    flush()

    if prompts == 0 and events:
        prompts = 1
    return {"provider": "claude-code", "model": pick_model(model_counts, model) or "Claude Code", "prompts": prompts, "events": condense(events)}


def parse_codex(text: str) -> dict:
    events = []
    current = new_event()
    seen_prompts = set()
    prompts = 0
    model = ""
    model_counts = {}
    previous = None
    saw_usage = False

    def flush():
        nonlocal current
        if event_total(current) > 0:
            events.append(current)
        current = new_event()

    for index, raw in enumerate(text.splitlines()):
        raw = raw.strip()
        if not raw:
            continue
        try:
            entry = json.loads(raw)
        except Exception:
            continue
        if not isinstance(entry, dict):
            continue
        t = entry.get("type")
        payload = entry.get("payload")
        if not isinstance(payload, dict):
            payload = {}
        if payload.get("model") and t in ("turn_context", "session_meta"):
            model = str(payload.get("model"))
            if t == "turn_context":
                model_counts[model] = model_counts.get(model, 0) + 1
        if t != "event_msg":
            continue
        if payload.get("type") == "user_message":
            key = str(payload.get("client_id") or payload.get("id") or index)
            if key not in seen_prompts:
                seen_prompts.add(key)
                prompts += 1
                flush()
                prompt = clean_prompt(
                    extract_prompt(payload.get("message") or payload.get("text") or payload.get("prompt"))
                )
                if prompt:
                    current["prompt"] = prompt
        elif payload.get("type") == "token_count":
            info = payload.get("info")
            if not isinstance(info, dict):
                continue
            total = info.get("total_token_usage")
            if isinstance(total, dict):
                inp = num(total.get("input_tokens"))
                cached = num(total.get("cached_input_tokens"))
                out = num(total.get("output_tokens"))
                prev_in = num(previous.get("input_tokens")) if isinstance(previous, dict) else 0
                prev_cached = num(previous.get("cached_input_tokens")) if isinstance(previous, dict) else 0
                prev_out = num(previous.get("output_tokens")) if isinstance(previous, dict) else 0
                d_in = max(0, inp - prev_in)
                d_cached = max(0, cached - prev_cached)
                d_out = max(0, out - prev_out)
                current["freshInput"] += max(0, d_in - d_cached)
                current["cacheRead"] += d_cached
                current["output"] += d_out
                previous = total
                saw_usage = True
            else:
                last = info.get("last_token_usage")
                if isinstance(last, dict):
                    inp = num(last.get("input_tokens"))
                    cached = num(last.get("cached_input_tokens"))
                    current["freshInput"] += max(0, inp - cached)
                    current["cacheRead"] += cached
                    current["output"] += num(last.get("output_tokens"))
                    saw_usage = True
    flush()
    if prompts == 0 and saw_usage:
        prompts = 1
    return {"provider": "codex", "model": pick_model(model_counts, model) or "Codex", "prompts": prompts, "events": condense(events)}


def parse_opencode(text: str) -> dict:
    root = json.loads(text)
    if not isinstance(root, dict) or not isinstance(root.get("messages"), list):
        raise ValueError("missing messages list")
    info = root.get("info") if isinstance(root.get("info"), dict) else {}
    events = []
    current = new_event()
    seen = set()
    prompts = 0
    model = ""
    model_counts = {}

    def flush():
        nonlocal current
        if event_total(current) > 0:
            events.append(current)
        current = new_event()

    for index, msg in enumerate(root["messages"]):
        if not isinstance(msg, dict):
            continue
        mi = msg.get("info") if isinstance(msg.get("info"), dict) else msg
        role = mi.get("role")
        if not role and mi.get("type") in ("assistant", "user"):
            role = mi.get("type")
        if role == "user":
            prompts += 1
            flush()
            prompt = clean_prompt(
                extract_prompt(
                    mi.get("text")
                    if mi.get("text") is not None
                    else mi.get("content")
                    if mi.get("content") is not None
                    else msg.get("parts")
                    if msg.get("parts") is not None
                    else mi.get("parts")
                )
            )
            if prompt:
                current["prompt"] = prompt
            continue
        if role != "assistant":
            continue
        key = str(mi.get("id") or index)
        if key in seen:
            continue
        seen.add(key)
        tokens = mi.get("tokens")
        if isinstance(tokens, dict):
            cache = tokens.get("cache") if isinstance(tokens.get("cache"), dict) else {}
            current["freshInput"] += num(tokens.get("input"))
            current["output"] += num(tokens.get("output"))
            current["thinking"] += num(tokens.get("reasoning"))
            current["cacheRead"] += num(cache.get("read"))
            current["cacheWrite"] += num(cache.get("write"))
        model_info = mi.get("model") if isinstance(mi.get("model"), dict) else {}
        provider = mi.get("providerID") or model_info.get("providerID") or info.get("providerID")
        model_id = mi.get("modelID") or model_info.get("id") or info.get("modelID")
        next_model = "/".join([str(x) for x in (provider, model_id) if x])
        if next_model:
            model = next_model
            model_counts[model] = model_counts.get(model, 0) + 1
    flush()
    if prompts == 0 and root["messages"]:
        prompts = 1
    return {"provider": "opencode", "model": pick_model(model_counts, model) or "OpenCode", "prompts": prompts, "events": condense(events)}


def newest(paths):
    paths = [p for p in paths if os.path.isfile(p)]
    if not paths:
        return None
    return max(paths, key=lambda p: os.path.getmtime(p))


def runtime_provider() -> str | None:
    env = os.environ
    if env.get("OPENCODE") or env.get("OPENCODE_SESSION_ID"):
        return "opencode"
    if env.get("CLAUDECODE") or any(k.startswith("CLAUDE_CODE") for k in env):
        return "claude-code"
    pid = os.getpid()
    for _ in range(10):
        try:
            stat = open(f"/proc/{pid}/stat").read().split()
            ppid = int(stat[3])
            cmd = open(f"/proc/{pid}/cmdline", "rb").read().replace(b"\0", b" ").decode("utf-8", "ignore").lower()
        except Exception:
            break
        if "opencode" in cmd:
            return "opencode"
        if "claude" in cmd:
            return "claude-code"
        if "codex" in cmd:
            return "codex"
        if ppid <= 1:
            break
        pid = ppid
    return None


def discover_path(provider: str, explicit_path: str | None):
    if explicit_path:
        return explicit_path
    home = os.path.expanduser("~")
    if provider == "claude-code":
        files = glob.glob(os.path.join(home, ".claude", "projects", "**", "*.jsonl"), recursive=True)
        main = [p for p in files if not os.path.basename(p).startswith("agent-")]
        found = newest(main) or newest(files)
        if found:
            return found
        raise FileNotFoundError("no Claude Code transcript found in ~/.claude/projects")
    if provider == "codex":
        files = glob.glob(os.path.join(home, ".codex", "sessions", "**", "rollout-*.jsonl"), recursive=True)
        found = newest(files)
        if found:
            return found
        raise FileNotFoundError("no Codex transcript found in ~/.codex/sessions")
    if provider == "opencode":
        files = glob.glob(os.path.join(home, ".local", "share", "opencode", "storage", "message", "*", "*.json"))
        if files:
            # newest session folder
            newest_file = newest(files)
            return os.path.dirname(newest_file)
        return None
    raise ValueError(f"unknown provider: {provider}")


def opencode_newest_from_db() -> str | None:
    try:
        import sqlite3

        db = os.path.expanduser("~/.local/share/opencode/opencode.db")
        if not os.path.isfile(db):
            return None
        con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
        try:
            tables = {r[0] for r in con.execute("select name from sqlite_master where type='table'")}
            if "session_v2" in tables:
                row = con.execute(
                    "select id from session_v2 where parent_id is null order by time_updated desc limit 1"
                ).fetchone()
                if row:
                    return str(row[0])
            if "session" in tables:
                row = con.execute("select id from session order by time_updated desc limit 1").fetchone()
                if row:
                    return str(row[0])
        finally:
            con.close()
    except Exception:
        return None
    return None


def opencode_export_from_cli(session_id: str | None) -> str:
    try:
        if not session_id:
            listed = subprocess.run(
                ["opencode", "session", "list", "--format", "json", "-n", "1"],
                capture_output=True,
                text=True,
                timeout=25,
            )
            sessions = []
            if listed.returncode == 0 and listed.stdout.strip():
                try:
                    sessions = json.loads(listed.stdout)
                except Exception:
                    sessions = []
            if sessions:
                session_id = sessions[0]["id"]
            else:
                session_id = opencode_newest_from_db()
            if not session_id:
                raise RuntimeError("no OpenCode sessions found")
        exported = subprocess.run(
            ["opencode", "session", "export", str(session_id)],
            capture_output=True,
            text=True,
            timeout=45,
        )
        if exported.returncode != 0 or not exported.stdout.strip():
            raise RuntimeError(exported.stderr.strip() or "opencode session export failed")
        return exported.stdout
    except FileNotFoundError:
        raise FileNotFoundError("opencode CLI not found; pass --path to an exported JSON")


def parse_opencode_storage(folder: str) -> str:
    files = glob.glob(os.path.join(folder, "*.json"))
    messages = []
    for path in files:
        try:
            with open(path, "r", encoding="utf-8") as fh:
                data = json.load(fh)
        except Exception:
            continue
        if isinstance(data, dict):
            messages.append(data)
    messages.sort(key=lambda m: (m.get("time") or {}).get("created", 0) if isinstance(m.get("time"), dict) else 0)
    if not messages:
        raise ValueError("no message files in OpenCode storage folder")
    return json.dumps({"messages": messages})


def parse_text(provider: str, text: str) -> dict:
    if provider == "claude-code":
        return parse_claude(text)
    if provider == "codex":
        return parse_codex(text)
    if provider == "opencode":
        return parse_opencode(text)
    raise ValueError(f"unknown provider: {provider}")


def summarize(payload: dict) -> None:
    events = payload["events"]
    totals = {k: sum(num(e.get(k)) for e in events) for k in ("freshInput", "cacheRead", "cacheWrite", "output", "thinking")}
    active = (
        totals["freshInput"]
        + totals["cacheWrite"]
        + totals["cacheRead"] * payload["cacheFactor"]
        + totals["output"]
        + totals["thinking"]
    )
    water_ml = active * (0.91 + 0.002) / 1210
    print("GULP — real session", file=sys.stderr)
    print(f"  provider: {payload['provider']}", file=sys.stderr)
    print(f"  model: {payload['model']}", file=sys.stderr)
    print(f"  prompts: {payload['prompts']} · events: {len(events)}", file=sys.stderr)
    print(f"  active tokens: {round(active):,}", file=sys.stderr)
    print(
        f"  water: {water_ml:.2f} mL ≈ {water_ml / 250:.2f} × 250 mL glass · {int(water_ml // 20)} balloon blasts",
        file=sys.stderr,
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Upload coding-session token totals to Gulp and print a share link.")
    parser.add_argument("--provider", choices=("auto",) + PROVIDERS, default="auto")
    parser.add_argument("--path", help="session file or OpenCode storage folder")
    parser.add_argument("--session", help="OpenCode session id for export")
    parser.add_argument("--endpoint", default=DEFAULT_ENDPOINT)
    parser.add_argument("--cache-factor", type=float, default=0.25)
    parser.add_argument("--dry-run", action="store_true", help="print the payload without uploading")
    args = parser.parse_args()

    if not (0 <= args.cache_factor <= 1):
        print("error: --cache-factor must be between 0 and 1", file=sys.stderr)
        return 2

    try:
        provider = args.provider
        path = args.path
        text = None

        if provider == "auto" and not path:
            detected_runtime = runtime_provider()
            if detected_runtime:
                provider = detected_runtime
        elif provider == "auto" and args.session:
            provider = "opencode"

        opencode_session = args.session
        if provider == "opencode" and not opencode_session and os.environ.get("OPENCODE_SESSION_ID"):
            opencode_session = os.environ.get("OPENCODE_SESSION_ID")

        # OpenCode: prefer the CLI export when we have no explicit path
        if provider == "opencode" and not path:
            text = opencode_export_from_cli(opencode_session)

        if text is None:
            if path:
                if os.path.isdir(path):
                    if provider == "auto":
                        provider = "opencode"
                    text = parse_opencode_storage(path)
                else:
                    with open(path, "r", encoding="utf-8") as fh:
                        text = fh.read()
            elif provider == "auto":
                # discover by checking each provider
                last_error = None
                for candidate in ("claude-code", "codex", "opencode"):
                    try:
                        if candidate == "opencode":
                            text = opencode_export_from_cli(args.session or os.environ.get("OPENCODE_SESSION_ID"))
                        else:
                            found = discover_path(candidate, None)
                            with open(found, "r", encoding="utf-8") as fh:
                                text = fh.read()
                        provider = candidate
                        break
                    except Exception as exc:  # try next provider
                        last_error = exc
                if text is None:
                    print(f"error: could not find a session file ({last_error})", file=sys.stderr)
                    return 1
            else:
                if provider == "opencode":
                    found = discover_path("opencode", None)
                    if found and os.path.isdir(found):
                        text = parse_opencode_storage(found)
                    else:
                        text = opencode_export_from_cli(opencode_session)
                else:
                    found = discover_path(provider, None)
                    with open(found, "r", encoding="utf-8") as fh:
                        text = fh.read()

            if provider == "auto":
                provider = detect_provider(text) or ""

        if not text or not text.strip():
            print("error: empty session file", file=sys.stderr)
            return 1

        if not provider:
            provider = detect_provider(text) or ""
        if provider not in PROVIDERS:
            print("error: could not detect the session format (use --provider)", file=sys.stderr)
            return 1

        parsed = parse_text(provider, text)
        events = parsed["events"]
        if not events:
            print("error: no token usage found in this session", file=sys.stderr)
            return 1

        totals = {k: sum(num(e.get(k)) for e in events) for k in ("freshInput", "cacheRead", "cacheWrite", "output", "thinking")}
        payload = {
            "provider": provider,
            "model": parsed["model"],
            "prompts": parsed["prompts"],
            "cacheFactor": args.cache_factor,
            **totals,
            "events": events,
        }
        summarize(payload)

        if args.dry_run:
            print(json.dumps(payload))
            return 0

        data = json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(
            args.endpoint.rstrip("/") + "/api/simulate",
            data=data,
            headers={"content-type": "application/json", "user-agent": "gulp-upload/1.0"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                result = json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", "replace")
            try:
                message = json.loads(body).get("error", body)
            except Exception:
                message = body
            print(f"error: upload failed ({exc.code}): {message}", file=sys.stderr)
            return 1

        link = result.get("url") or ""
        endpoint = args.endpoint.rstrip("/")
        if link and endpoint != DEFAULT_ENDPOINT:
            if "/s/" in link:
                link = endpoint + link[link.index("/s/"):]
            elif result.get("id"):
                link = f"{endpoint}/s/{result['id']}"
        totals_result = result.get("totals") or {}
        print(f"link: {link}", file=sys.stderr)
        print(
            f"water: {totals_result.get('waterMl', 0):.2f} mL · {totals_result.get('blasts', 0)} balloon blasts",
            file=sys.stderr,
        )
        print(link)
        return 0
    except Exception as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
