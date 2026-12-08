from datetime import date, datetime, time, timezone

from app.common.dateparse import (
    extract_hashtags,
    local_today,
    parse_note_dates,
    slugify,
)


def anchor() -> datetime:
    # Tuesday 2026-12-08 10:00 UTC
    return datetime(2026, 12, 8, 10, 0, tzinfo=timezone.utc)


def test_label_excludes_hashtags():
    refs = parse_note_dates("/date 2026-12-25 Holiday #idea", anchor(), "UTC")
    assert refs[0].label == "Holiday"
    assert extract_hashtags("/date 2026-12-25 Holiday #idea") == ["idea"]


def test_iso_date_with_time_and_label():
    refs = parse_note_dates("/date 2026-12-25 18:30 Holiday dinner", anchor(), "UTC")
    assert len(refs) == 1
    assert refs[0].target_date == date(2026, 12, 25)
    assert refs[0].target_time == time(18, 30)
    assert refs[0].label == "Holiday dinner"


def test_relative_keywords():
    body = "/date today\n/date tomorrow Buy milk\n/date yesterday"
    refs = parse_note_dates(body, anchor(), "UTC")
    assert [r.target_date for r in refs] == [
        date(2026, 12, 8),
        date(2026, 12, 9),
        date(2026, 12, 7),
    ]
    assert refs[1].label == "Buy milk"


def test_next_and_last_weekday():
    refs = parse_note_dates("/date next friday Dentist\n/date last monday", anchor(), "UTC")
    assert refs[0].target_date == date(2026, 12, 11)
    assert refs[0].label == "Dentist"
    assert refs[1].target_date == date(2026, 12, 7)


def test_quoted_natural_phrase():
    refs = parse_note_dates('/date "in 3 days" Follow up', anchor(), "UTC")
    assert len(refs) == 1
    assert refs[0].target_date == date(2026, 12, 11)
    assert refs[0].label == "Follow up"


def test_timezone_anchor_shifts_today():
    # 2026-12-08 16:00 UTC is 2026-12-09 01:00 in Tokyo.
    late = datetime(2026, 12, 8, 16, 0, tzinfo=timezone.utc)
    refs = parse_note_dates("/date today", late, "Asia/Tokyo")
    assert refs[0].target_date == date(2026, 12, 9)


def test_multiple_directives_and_non_matching_lines():
    body = "Lunch /date 2026-01-02\n#idea /date tomorrow\nnot a directive"
    refs = parse_note_dates(body, anchor(), "UTC")
    assert [r.target_date for r in refs] == [date(2026, 1, 2), date(2026, 12, 9)]


def test_hashtags_unique_in_order_and_unicode():
    tags = extract_hashtags("#Idea #travel #idea #日本語 #with-dash")
    assert tags == ["Idea", "travel", "日本語", "with-dash"]


def test_slugify():
    assert slugify("Hello, World!") == "hello-world"
    assert slugify("  --  ").startswith("tag-")
    assert slugify("  --  ") == slugify("  --  ")


def test_local_today_uses_timezone():
    assert local_today("UTC") == datetime.now(timezone.utc).date()


def test_directive_stops_before_markdown_link():
    body = "/date 2026-11-20 with [docs](https://example.com)"
    refs = parse_note_dates(body, anchor(), "UTC")
    assert len(refs) == 1
    assert refs[0].target_date == date(2026, 11, 20)
    assert refs[0].raw_expression == "2026-11-20 with"
    assert refs[0].label == "with"


def test_directive_stops_before_note_link():
    body = "/date 2026-12-01 [[note:abc|Title]]"
    refs = parse_note_dates(body, anchor(), "UTC")
    assert len(refs) == 1
    assert refs[0].target_date == date(2026, 12, 1)
    assert refs[0].raw_expression == "2026-12-01"
    assert refs[0].label is None


def test_trailing_punctuation_after_iso_date_and_hashtag():
    body = "/date 2026-12-20. #tag"
    refs = parse_note_dates(body, anchor(), "UTC")
    assert len(refs) == 1
    assert refs[0].target_date == date(2026, 12, 20)
    assert refs[0].label is None
    assert refs[0].raw_expression == "2026-12-20. #tag"
    assert extract_hashtags(body) == ["tag"]


def test_trailing_punctuation_after_relative_and_weekday():
    body = "/date today, Buy milk.\n/date next friday. Dentist!"
    refs = parse_note_dates(body, anchor(), "UTC")
    assert [r.target_date for r in refs] == [date(2026, 12, 8), date(2026, 12, 11)]
    assert [r.label for r in refs] == ["Buy milk", "Dentist"]
