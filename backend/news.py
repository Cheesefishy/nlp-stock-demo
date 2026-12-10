"""Search Eastmoney's public news index and persist raw and cleaned text."""

from contextlib import closing
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from http.client import HTTPException
import json
from pathlib import Path
import re
import sqlite3
import unicodedata
from urllib.parse import quote, urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen


SOURCE = "东方财富网"
ENDPOINT = "https://search-api-web.eastmoney.com/search/jsonp"
INDEX = "cmsArticleWebOld"
PAGE_SIZE = 10
CACHE_TTL = timedelta(minutes=3)
CHINA_TIME = timezone(timedelta(hours=8))
COLUMNS = (
    "article_id", "url", "published_at", "publisher",
    "title", "summary", "raw_title", "raw_summary",
)


class SourceUnavailable(Exception):
    """Eastmoney failed to return a usable news response."""


def normalize_query(value):
    query = " ".join(unicodedata.normalize("NFKC", value).split())
    code = re.fullmatch(r"(?:(?:SH|SZ|BJ)(\d{6})|(\d{6})(?:\.(?:SH|SZ|BJ))?)",
                        query, re.IGNORECASE | re.ASCII)
    if code:
        return code.group(1) or code.group(2)
    if not 1 <= len(query) <= 40 or not all(
        char.isalnum() or char in " .·-+&" for char in query
    ) or not any(char.isalnum() for char in query):
        raise ValueError("请输入 6 位 A 股代码或 1–40 字的搜索关键词")
    return query


class PlainText(HTMLParser):
    BLOCKS = {"br", "p", "div", "li", "tr"}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []
        self.ignored = None

    def handle_starttag(self, tag, attrs):
        if tag in {"script", "style"}:
            self.ignored = tag
        elif tag in self.BLOCKS:
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag == self.ignored:
            self.ignored = None
        elif tag in self.BLOCKS:
            self.parts.append(" ")

    def handle_data(self, data):
        if self.ignored is None:
            self.parts.append(data)


def clean_text(raw):
    parser = PlainText()
    parser.feed(raw)
    parser.close()
    visible = "".join(char for char in "".join(parser.parts)
                      if char.isprintable() or char.isspace())
    return " ".join(visible.split())


def canonical_url(raw):
    try:
        url = urlsplit(raw)
    except ValueError:
        return ""
    if url.scheme not in {"http", "https"} or not url.path:
        return ""
    host = url.hostname or ""
    if url.netloc.lower() != host or not (
        host == "eastmoney.com" or host.endswith(".eastmoney.com")
    ):
        return ""
    return urlunsplit(("https", host, url.path, "", ""))


def fetch_articles(query):
    params = {
        "uid": "", "keyword": query, "type": [INDEX], "client": "web",
        "clientType": "web", "clientVersion": "curr",
        "params": {INDEX: {
            "searchScope": "default", "sort": "default", "pageIndex": 1,
            "pageSize": PAGE_SIZE, "preTag": "<em>", "postTag": "</em>",
        }},
    }
    encoded = json.dumps(params, ensure_ascii=False, separators=(",", ":"))
    url = ENDPOINT + "?" + urlencode({"cb": "finScope", "param": encoded}, quote_via=quote)
    request = Request(url, headers={
        "Accept": "*/*",
        "Referer": "https://so.eastmoney.com/",
        "User-Agent": "FinScope/2.0 (NLP course project)",
    })
    try:
        with urlopen(request, timeout=8) as response:
            raw = response.read(1_000_001).decode("utf-8-sig")
        match = re.fullmatch(r"finScope\((.*)\)\s*;?", raw.strip(), re.DOTALL)
        if not match or len(raw) > 1_000_000:
            raise ValueError("unexpected JSONP response")
        payload = json.loads(match.group(1))
        articles = payload["result"][INDEX]
        if payload["code"] != 0 or not isinstance(articles, list):
            raise ValueError("news result unavailable")
        return articles
    except (OSError, HTTPException, ValueError, KeyError, TypeError) as exc:
        raise SourceUnavailable("东方财富新闻暂时无法获取") from exc


def structure_articles(rows):
    items, seen_ids, seen_urls, seen_titles = [], set(), set(), set()
    duplicates, discarded = 0, 0
    for row in rows:
        if not isinstance(row, dict):
            discarded += 1
            continue
        raw_title = row.get("title") or ""
        raw_summary = row.get("content") or ""
        if not isinstance(raw_title, str) or not isinstance(raw_summary, str):
            discarded += 1
            continue

        url = canonical_url(str(row.get("url") or ""))
        title = clean_text(raw_title)
        if not url or not title:
            discarded += 1
            continue
        article_id = str(row.get("code") or "")
        title_key = unicodedata.normalize("NFKC", title).casefold()
        if (article_id and article_id in seen_ids) or url in seen_urls or title_key in seen_titles:
            duplicates += 1
            continue
        if article_id:
            seen_ids.add(article_id)
        seen_urls.add(url)
        seen_titles.add(title_key)
        items.append(dict(zip(COLUMNS, (
            article_id, url, str(row.get("date") or ""),
            clean_text(str(row.get("mediaName") or "")),
            title, clean_text(raw_summary), raw_title, raw_summary,
        ))))
    return items, duplicates, discarded


def connect(db_path):
    db_path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(str(db_path), timeout=5)
    db.row_factory = sqlite3.Row
    return db


def search(query, db_path):
    """Return a fresh snapshot or the last stored snapshot on upstream failure."""
    key = query.casefold()
    with closing(connect(Path(db_path))) as db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS news_searches (
                query TEXT PRIMARY KEY, fetched_at TEXT NOT NULL, received INTEGER NOT NULL,
                duplicates INTEGER NOT NULL, discarded INTEGER NOT NULL
            )
        """)
        db.execute("""
            CREATE TABLE IF NOT EXISTS news_items (
                query TEXT NOT NULL, rank INTEGER NOT NULL,
                article_id TEXT NOT NULL, url TEXT NOT NULL, published_at TEXT NOT NULL,
                publisher TEXT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL,
                raw_title TEXT NOT NULL, raw_summary TEXT NOT NULL,
                PRIMARY KEY (query, rank), UNIQUE (query, url)
            )
        """)
        with db:
            db.execute("BEGIN")
            row = db.execute("SELECT * FROM news_searches WHERE query = ?", (key,)).fetchone()
            cached = None
            if row:
                cached = dict(row)
                cached["items"] = [
                    dict(item) for item in db.execute(
                        f"SELECT {', '.join(COLUMNS)} FROM news_items WHERE query = ? ORDER BY rank",
                        (key,),
                    )
                ]

        if cached:
            age = datetime.now(CHINA_TIME) - datetime.fromisoformat(cached["fetched_at"])
            if timedelta(0) <= age < CACHE_TTL:
                return {**cached, "query": query, "source": SOURCE, "mode": "cache"}

        try:
            rows = fetch_articles(query)
            items, duplicates, discarded = structure_articles(rows)
            if rows and not items:
                raise SourceUnavailable("东方财富新闻返回的记录无法解析")
        except SourceUnavailable:
            if cached is None:
                raise
            return {**cached, "query": query, "source": SOURCE, "mode": "stale"}

        fetched_at = datetime.now(CHINA_TIME).isoformat()
        with db:
            db.execute(
                "REPLACE INTO news_searches VALUES (?, ?, ?, ?, ?)",
                (key, fetched_at, len(rows), duplicates, discarded),
            )
            db.execute("DELETE FROM news_items WHERE query = ?", (key,))
            db.executemany(
                "INSERT INTO news_items VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                ((key, rank, *(item[column] for column in COLUMNS))
                 for rank, item in enumerate(items, start=1)),
            )

    return {
        "query": query, "source": SOURCE, "mode": "live", "fetched_at": fetched_at,
        "received": len(rows), "duplicates": duplicates, "discarded": discarded,
        "items": items,
    }
