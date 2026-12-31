# 사진은 Supabase Storage의 공개 버킷에 둔다. DB(studio_photos)에는 경로만 남긴다
import os

import requests

# 주소의 기본값은 `supabase start`로 띄운 로컬 Storage다. secret key는 저장소에 두지 않고 환경 변수로만 받는다
SUPABASE_URL = (os.environ.get("GOYO_SUPABASE_URL") or "http://127.0.0.1:54321").rstrip("/")
SECRET_KEY = os.environ.get("GOYO_SUPABASE_SECRET_KEY", "")
BUCKET = "studio-photos"
TIMEOUT = 10


class StorageError(Exception):
    pass


def public_url(path):
    return f"{SUPABASE_URL}/storage/v1/object/public/{BUCKET}/{path}"


def _call(method, path, **kwargs):
    if not SECRET_KEY:
        raise StorageError("GOYO_SUPABASE_SECRET_KEY가 없어요")
    headers = {"apikey": SECRET_KEY, "Authorization": f"Bearer {SECRET_KEY}", **kwargs.pop("headers", {})}
    try:
        return requests.request(method, f"{SUPABASE_URL}/storage/v1/{path}", headers=headers, timeout=TIMEOUT, **kwargs)
    except requests.RequestException as e:
        raise StorageError(type(e).__name__) from None


def _put(path, data, mime):
    # 지운 사진이 브라우저에 오래 남지 않게 하루만 들고 있게 한다(예전 /api/public/photos와 같다)
    return _call("POST", f"object/{BUCKET}/{path}", data=data, headers={"Content-Type": mime, "Cache-Control": "max-age=86400"})


def upload(path, data, mime):
    res = _put(path, data, mime)
    if res.status_code in (400, 404) and "Bucket not found" in res.text:
        # 새 프로젝트의 첫 사진이다. 버킷을 만들고 한 번 더 올린다
        _call("POST", "bucket", json={"id": BUCKET, "name": BUCKET, "public": True})
        res = _put(path, data, mime)
    if not res.ok:
        raise StorageError(f"upload {res.status_code}")


def remove(paths):
    paths = list(paths)
    if not paths:
        return
    res = _call("DELETE", f"object/{BUCKET}", json={"prefixes": paths})
    if not res.ok:
        raise StorageError(f"remove {res.status_code}")
