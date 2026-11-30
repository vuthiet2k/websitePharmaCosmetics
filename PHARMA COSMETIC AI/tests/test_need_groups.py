"""
30/11/2026 SPEC-CHAT-AI-2 T4 (C2-13, C2-14, C2-15): bộ câu thử chuẩn cho kind / need / nhóm SP-bài.

Quy tắc nhóm (không chấm cảm tính): SP/bài thuộc nhóm khi TIÊU ĐỀ (đã bỏ dấu) khớp NEED_T_RE[nhóm] trong app/main.py
(hàm in_need; riêng «nám/thâm» khớp chữ có dấu). Với kind=products phải đủ 3/3 SP và 2/2 bài đều thuộc nhóm.
Cùng danh sách câu này được cloudflare/test/parity.test.mjs nạp qua `python tests/test_need_groups.py --dump`
để so Worker == Python trên kind, need, products, articles, routine, contact.
Chạy bảng kết quả: python -m pytest -q -s tests/test_need_groups.py
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ.setdefault("RATE_LIMIT_PER_MIN", "100000")

from fastapi.testclient import TestClient  # noqa: E402

from app import main  # noqa: E402
from app.hybrid_rag import fold  # noqa: E402

client = TestClient(main.app)

# (câu hỏi, kind mong đợi, need mong đợi)
CASES = [
    ("da dầu mụn dùng gì", "products", "mun"),
    ("kem trị mụn", "products", "mun"),
    ("mụn ẩn mụn cám theo chu kỳ", "products", "mun"),
    ("kem trị nám tàn nhang", "products", "nam"),
    ("serum làm mờ thâm nám", "products", "nam"),
    ("phục hồi da sau peel", "products", "phuc_hoi"),
    ("dưỡng da sau điều trị laser", "products", "phuc_hoi"),
    ("viên uống chống nắng nội sinh", "products", "chong_nang"),
    ("kem chống nắng cho da dầu", "products", "chong_nang"),
    ("KCN cho da nhạy cảm", "products", "chong_nang"),
    ("kem dưỡng cho da nhạy cảm", "products", "nhay_cam"),
    ("da mỏng yếu dễ kích ứng", "products", "nhay_cam"),
    ("chu trình skincare tối giản cho da hỗn hợp thiên dầu", "routine", None),
    ("quy trình dưỡng da buổi sáng", "routine", None),
    ("đang mang bầu có dùng được retinol không", "pregnancy", None),
    ("tôi đang cho con bú dùng vitamin c được không", "pregnancy", None),
    ("da bị đỏ rát sau khi dùng BHA", "irritation", None),
    ("bôi kem xong mặt sưng đỏ", "irritation", None),
    ("địa chỉ cửa hàng ở đâu", "store", None),
    ("đặt lịch với chuyên gia", "store", None),
    ("giờ mở cửa", "store", None),
]
NEW_KEYS = ("kind", "need", "products", "articles", "routine", "contact")


def ask(q):
    main._hits.clear()
    resp = client.post("/api/v1/chat", json={"messages": [{"role": "user", "content": q}]})
    assert resp.status_code == 200, q
    return resp.json()


def view(r):
    return {k: r[k] for k in NEW_KEYS}


def test_case_count():
    assert len(CASES) >= 15
    for need in ("mun", "nam", "phuc_hoi", "chong_nang", "nhay_cam"):
        assert sum(1 for _, k, n in CASES if k == "products" and n == need) >= 2, need
    assert {k for _, k, _ in CASES} >= {"products", "routine", "pregnancy", "irritation", "store"}


def test_kind_need_and_group_membership():
    rows = []
    for q, kind, need in CASES:
        r = ask(q)
        assert r["kind"] == kind, f"{q}: kind={r['kind']}"
        assert r["need"] == need, f"{q}: need={r['need']}"
        if kind == "products":
            # 3/3 SP và 2/2 bài đúng nhóm theo in_need (từ khoá tiêu đề)
            assert len(r["products"]) == 3 and len(r["articles"]) == 2, f"{q}: {len(r['products'])} SP, {len(r['articles'])} bài"
            assert all(main.in_need(need, p["title"]) for p in r["products"]), q
            assert all(main.in_need(need, a["title"]) for a in r["articles"]), q
            assert all(p["url"].startswith("/products/") and p["handle"] and p["url"].endswith(p["handle"]) for p in r["products"]), q
            assert all(a["url"].startswith("/blogs/") for a in r["articles"]), q
            assert r["routine"] is None and r["contact"] is False, q
        rows.append((q, kind, need, r["kind"], r["need"], len(r["products"]), len(r["articles"]), "đạt"))
    print("\n{:<56} {:<10} {:<11} {:<10} {:<11} SP bài  kết quả".format("câu thử", "kind mong", "need mong", "kind", "need"))
    for q, k, n, rk, rn, np_, na, st in rows:
        print("{:<56} {:<10} {:<11} {:<10} {:<11} {}/3 {}/2  {}".format(q[:55], k, str(n), rk, str(rn), np_, na, st))


def test_viên_uống_chống_nắng_không_lệch_nhóm():
    # C2-13: không ra viên uống trị nám; 2 bài không về peel/nám/nội tiết
    r = ask("viên uống chống nắng nội sinh")
    assert r["kind"] == "products" and r["need"] == "chong_nang"
    bad = re.compile(r"peel|nam|noi tiet|tham")
    for p in r["products"]:
        assert not re.search(r"(?<!\w)nám(?!\w)", p["title"].lower()), p["title"]
    for a in r["articles"]:
        assert not bad.search(fold(a["title"])), a["title"]
        assert re.search(r"chong nang|spf", fold(a["title"])), a["title"]


def test_pregnancy_irritation_store_contact_rules():
    for q, kind, _ in CASES:
        r = ask(q)
        if kind == "pregnancy":
            assert r["products"] == [] and r["related_products"] == [] and r["routine"] is None and r["contact"] is True, q
        if kind in ("irritation", "store"):
            assert r["contact"] is True and r["products"] == [], q
        if kind in ("products", "routine"):
            assert r["contact"] is False, q


def test_routine_shape_and_step_types():
    for q in ("chu trình skincare tối giản cho da hỗn hợp thiên dầu", "quy trình dưỡng da buổi sáng"):
        r = ask(q)
        assert r["kind"] == "routine" and r["need"] is None and r["products"] == [] and r["articles"] == []
        rt = r["routine"]
        want = {"am": ("clean", "treat", "sun"), "pm": ("clean", "treat", "moist")}
        for blk in ("am", "pm"):
            assert [s["step"] for s in rt[blk]] == [0, 1, 2], q
            for s, kd in zip(rt[blk], want[blk]):
                pr = s["product"]
                if pr is None:  # không có SP đúng bước ⇒ chỉ tên bước (trang không dựng thẻ trống)
                    continue
                f = fold(pr["title"])
                _, ok_re, ex_re = main.ROUTINE_KINDS[kd]
                assert ok_re.search(f) and not ex_re.search(f), (q, blk, kd, pr["title"])
                assert set(pr) == {"url", "handle", "title"} and pr["url"].startswith("/products/"), pr
        assert any(s["product"] for blk in ("am", "pm") for s in rt[blk]), q  # dữ liệu hiện có tìm được SP


def test_contract_keeps_old_fields_and_drops_price_hint():
    for q, _, _ in CASES:
        r = ask(q)
        for k in ("reply", "related_products", "related_articles", "store_info", "needs_contact", "intent") + NEW_KEYS:
            assert k in r, (q, k)
        assert len(r["products"]) <= 3 and len(r["articles"]) <= 2, q
        assert "xem giá và thành phần chi tiết" not in r["reply"], q  # C2-03
        assert r["reply"].count("bác sĩ") == 0 and "Bác sĩ" not in r["reply"], q


def test_no_old_price_hint_in_source():
    base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for rel in ("app/main.py", "cloudflare/src/index.js"):
        assert "xem giá và thành phần chi tiết" not in open(os.path.join(base, rel), encoding="utf-8").read(), rel


def test_need_detection_edge_cases():
    # nám ≠ nấm; «nam giới» không phải nhu cầu nám
    assert main.detect_need(fold("trị nấm da chân"), "trị nấm da chân") is None
    assert main.detect_need(fold("kem trị nám"), "kem trị nám") == "nam"
    assert main.detect_need(fold("kem cho nam giới"), "kem cho nam giới") is None
    assert main.detect_need(fold("kem chống nắng trị nám"), "kem chống nắng trị nám") == "chong_nang"  # chống nắng ưu tiên (loại SP)


if __name__ == "__main__":
    if "--dump" in sys.argv:  # cho parity.test.mjs: danh sách câu + kết quả trường mới của bản Python
        out = {"cases": [{"q": q, "kind": k, "need": n} for q, k, n in CASES], "results": {q: view(ask(q)) for q, _, _ in CASES}}
        sys.stdout.reconfigure(encoding="utf-8")
        print(json.dumps(out, ensure_ascii=False))
