#!/usr/bin/env python3
"""把「範本填寫表」(xlsx) 轉成 src/schedule/templates/<id>.json。

用法：
  python3 scripts/template_xlsx_to_json.py docs/templates/aca-template-input-v2.xlsx src/schedule/templates/aca.json \
      --id aca --name "ACA 標準時程"

需要 openpyxl（pip install openpyxl）。xlsx 只讀「範本項目」分頁，欄位：
  編號、模組、階段、項目名稱、類型、工作日數、前置項目、負責方、客戶可見、適用條件、備註

前置項目格式：以逗號分隔；每個可以是項目編號或階段名稱；後面可加 ` +N`／`+N`（延遲 N 個工作日）
或 ` -N`（前面要有空白，避免和名稱裡的連字號混淆）。
kickoffId／goLiveId 自動推斷：第一個沒有前置的里程碑／最後一個沒有後續的里程碑；找不到或不唯一就報錯。
"""
import argparse
import json
import re
import sys

from openpyxl import load_workbook

KIND = {"任務": "task", "里程碑": "milestone"}
YESNO = {"是": True, "否": False}
LAG_RE = re.compile(r"^(?P<ref>.+?)(?:\s*\+\s*(?P<plus>\d+)|\s+-\s*(?P<minus>\d+))?$")


def parse_preds(text, where):
    out = []
    if text is None or str(text).strip() == "":
        return out
    for tok in str(text).split(","):
        tok = tok.strip()
        if not tok:
            continue
        m = LAG_RE.match(tok)
        if not m:
            raise SystemExit(f"{where}: 看不懂的前置「{tok}」")
        lag = int(m.group("plus")) if m.group("plus") else (-int(m.group("minus")) if m.group("minus") else 0)
        out.append({"ref": m.group("ref").strip(), "lag": lag})
    return out


def cell_text(v):
    if v is None:
        return None
    s = str(v).strip()
    return s or None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("xlsx")
    ap.add_argument("out")
    ap.add_argument("--id", required=True)
    ap.add_argument("--name", required=True)
    ap.add_argument("--version", type=int, default=1)
    a = ap.parse_args()

    wb = load_workbook(a.xlsx, data_only=True)
    ws = wb["範本項目"]
    head = [cell_text(c.value) for c in ws[1]]
    need = ["編號", "模組", "階段", "項目名稱", "類型", "工作日數", "前置項目", "負責方", "客戶可見", "適用條件", "備註"]
    idx = {}
    for n in need:
        if n not in head:
            raise SystemExit(f"找不到欄位：{n}")
        idx[n] = head.index(n)

    items, stage_order = [], []
    for r in ws.iter_rows(min_row=2, values_only=True):
        cid = cell_text(r[idx["編號"]])
        if not cid:
            continue
        where = f"{cid}"
        kind = KIND.get(cell_text(r[idx["類型"]]))
        if not kind:
            raise SystemExit(f"{where}: 類型必須是 任務／里程碑")
        days = r[idx["工作日數"]]
        if kind == "task":
            if days is None or int(days) != days or int(days) < 1:
                raise SystemExit(f"{where}: 任務的工作日數必須是 ≥1 的整數")
            days = int(days)
        else:
            if days not in (None, "", 0):
                raise SystemExit(f"{where}: 里程碑不填工作日數")
            days = None
        vis = YESNO.get(cell_text(r[idx["客戶可見"]]) or "是")
        if vis is None:
            raise SystemExit(f"{where}: 客戶可見必須是 是／否")
        stage = cell_text(r[idx["階段"]])
        module = cell_text(r[idx["模組"]])
        name = cell_text(r[idx["項目名稱"]])
        if not (stage and module and name):
            raise SystemExit(f"{where}: 模組、階段、項目名稱都要填")
        if stage not in stage_order:
            stage_order.append(stage)
        items.append({
            "id": cid,
            "module": module,
            "stage": stage,
            "name": name,
            "kind": kind,
            "days": days,
            "preds": parse_preds(r[idx["前置項目"]], where),
            "owner": cell_text(r[idx["負責方"]]) or "",
            "customerVisible": vis,
            "condition": cell_text(r[idx["適用條件"]]),
            "note": cell_text(r[idx["備註"]]) or "",
        })

    ids = {i["id"] for i in items}
    has_succ = set()
    stage_names = set(stage_order)
    for i in items:
        for p in i["preds"]:
            if p["ref"] in ids:
                has_succ.add(p["ref"])
            elif p["ref"] in stage_names:
                has_succ.update(x["id"] for x in items if x["stage"] == p["ref"])
    roots = [i["id"] for i in items if i["kind"] == "milestone" and not i["preds"]]
    sinks = [i["id"] for i in items if i["kind"] == "milestone" and i["id"] not in has_succ]
    if len(roots) != 1:
        raise SystemExit(f"kickoffId 不唯一：{roots}（需要剛好一個沒有前置的里程碑）")
    if len(sinks) != 1:
        raise SystemExit(f"goLiveId 不唯一：{sinks}（需要剛好一個沒有後續的里程碑）")

    doc = {
        "id": a.id,
        "name": a.name,
        "version": a.version,
        "kickoffId": roots[0],
        "goLiveId": sinks[0],
        "stages": [{"name": s, "customerVisible": True} for s in stage_order],
        "items": items,
    }
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"寫入 {a.out}：{len(items)} 項、{len(stage_order)} 個階段；kickoff={roots[0]}、goLive={sinks[0]}")


if __name__ == "__main__":
    sys.exit(main())
