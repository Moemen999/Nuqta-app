# Builds one HTML per slide (values embedded) and screenshots it with Edge headless.
# The app UI = the real screenshot as an <img>, scaled only; the phone's own status bar is clipped (crop px).
import html, json, os, subprocess, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
EDGE = r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
TPL = open(os.path.join(HERE, "compose.html"), encoding="utf-8").read()
def render(name, shot, bg, h, s, crop=130, w=1080, hgt=1350):
    page = (TPL.replace("{{SHOT}}", shot).replace("{{BG}}", bg).replace("{{H}}", html.escape(h))
               .replace("{{S}}", html.escape(s)).replace("{{CROP}}", str(crop)))
    p = os.path.join(HERE, f"_{name}.html"); open(p, "w", encoding="utf-8").write(page)
    out = os.path.join(HERE, "out", f"{name}.png")
    if os.path.exists(out): os.remove(out)
    subprocess.run([EDGE, "--headless=new", "--user-data-dir=" + os.path.join(os.environ["TEMP"], "edge-mk"),
        "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files", "--force-device-scale-factor=1",
        f"--window-size={w},{hgt}", "--virtual-time-budget=4000", "--screenshot=" + out, "file:///" + p.replace("\\", "/")],
        check=True, capture_output=True, timeout=90)
    # Edge's launcher returns before the screenshot is written — wait for a stable file
    for _ in range(120):
        if os.path.exists(out) and os.path.getsize(out) > 0:
            time.sleep(0.5); break
        time.sleep(0.5)
    else: raise SystemExit("no screenshot: " + out)
    os.remove(p); print("ok", out)
if __name__ == "__main__":
    for sl in json.load(open(os.path.join(HERE, sys.argv[1]), encoding="utf-8")): render(**sl)
