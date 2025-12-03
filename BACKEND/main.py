import os
import time
import uuid
import logging
import random
import httpx
import base64
import asyncio
import urllib.parse
from datetime import datetime, timedelta, date
from typing import List, Optional
from contextlib import asynccontextmanager

from fastapi import FastAPI, Depends, HTTPException, status, BackgroundTasks
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from pydantic import BaseModel, EmailStr
from apscheduler.schedulers.asyncio import AsyncIOScheduler

from sqlalchemy import Column, String, Boolean, DateTime, Date, Integer, Float, ForeignKey, Text, BigInteger, select, desc, delete
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker, declarative_base, relationship, selectinload
from passlib.context import CryptContext
from jose import JWTError, jwt

# --- Configuration ---
# FIX: Handle Render's postgres:// format
raw_db_url = os.getenv("DATABASE_URL", "postgresql+asyncpg://user:password@db:5432/viral_audio")
if raw_db_url and raw_db_url.startswith("postgres://"):
    DATABASE_URL = raw_db_url.replace("postgres://", "postgresql+asyncpg://", 1)
else:
    DATABASE_URL = raw_db_url

SECRET_KEY = os.getenv("SECRET_KEY", "supersecretkey_change_me_in_prod")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 30
SPOTIFY_CLIENT_ID = os.getenv("SPOTIFY_CLIENT_ID", "")
SPOTIFY_CLIENT_SECRET = os.getenv("SPOTIFY_CLIENT_SECRET", "")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# --- Database Setup ---
engine = create_async_engine(DATABASE_URL, echo=False)
AsyncSessionLocal = sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
Base = declarative_base()

class User(Base):
    __tablename__ = "users"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    email = Column(String, unique=True, index=True)
    hashed_password = Column(String)
    created_at = Column(DateTime, default=datetime.utcnow)

class Audio(Base):
    __tablename__ = "audios"
    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    external_id = Column(String, unique=True, index=True)
    source = Column(String, default="spotify")
    title = Column(String)
    artist = Column(String)
    preview_url = Column(String, nullable=True)
    thumbnail_url = Column(String, nullable=True)
    canonical_hash = Column(String, index=True)
    first_seen = Column(Date, default=date.today)
    last_seen = Column(Date, default=date.today)
    trend_score = Column(Float, default=0.0)
    created_at = Column(DateTime, default=datetime.utcnow)
    metrics = relationship("DailyMetric", back_populates="audio", cascade="all, delete")

class DailyMetric(Base):
    __tablename__ = "daily_metrics"
    id = Column(Integer, primary_key=True, index=True)
    audio_id = Column(String, ForeignKey("audios.id"))
    date = Column(Date, default=date.today)
    rank = Column(Integer)
    plays = Column(BigInteger, nullable=True)
    trend_score = Column(Float)
    audio = relationship("Audio", back_populates="metrics")

class Bookmark(Base):
    __tablename__ = "bookmarks"
    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(String, ForeignKey("users.id"))
    audio_id = Column(String, ForeignKey("audios.id"))
    created_at = Column(DateTime, default=datetime.utcnow)

# --- Schemas ---
class UserCreate(BaseModel):
    email: EmailStr
    password: str

class Token(BaseModel):
    access_token: str
    token_type: str

class MetricOut(BaseModel):
    date: date
    rank: int
    trend_score: float

class AudioOut(BaseModel):
    id: str
    external_id: str
    title: str
    artist: str
    source: str
    thumbnail_url: Optional[str]
    preview_url: Optional[str]
    trend_score: float
    metrics: List[MetricOut] = []
    class Config:
        from_attributes = True

# --- Auth Utils ---
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")

def get_password_hash(password): return pwd_context.hash(password)
def verify_password(plain, hashed): return pwd_context.verify(plain, hashed)
def create_access_token(data: dict):
    to_encode = data.copy()
    to_encode.update({"exp": datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

async def get_db():
    async with AsyncSessionLocal() as session:
        yield session

async def get_current_user(token: str = Depends(oauth2_scheme), db: AsyncSession = Depends(get_db)):
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        email: str = payload.get("sub")
    except JWTError: raise HTTPException(401)
    user = (await db.execute(select(User).where(User.email == email))).scalars().first()
    if not user: raise HTTPException(401)
    return user

# --- HYBRID SCRAPER ---
async def get_spotify_token():
    if not SPOTIFY_CLIENT_ID or not SPOTIFY_CLIENT_SECRET: return None
    auth_str = f"{SPOTIFY_CLIENT_ID}:{SPOTIFY_CLIENT_SECRET}"
    b64_auth = base64.b64encode(auth_str.encode()).decode()
    async with httpx.AsyncClient() as client:
        try:
            resp = await client.post("https://accounts.spotify.com/api/token", data={"grant_type": "client_credentials"}, headers={"Authorization": f"Basic {b64_auth}"}, timeout=10.0)
            if resp.status_code == 200: return resp.json().get("access_token")
            logger.error(f"Auth Failed: {resp.text}")
        except: pass
    return None

async def get_itunes_audio(title, artist):
    async with httpx.AsyncClient() as client:
        try:
            query = f"{title} {artist}"
            encoded_query = urllib.parse.quote(query)
            url = f"https://itunes.apple.com/search?term={encoded_query}&media=music&limit=1"
            resp = await client.get(url, timeout=5.0)
            if resp.status_code == 200:
                data = resp.json()
                if data.get('resultCount', 0) > 0:
                    return data['results'][0].get('previewUrl')
        except: pass
    return None

async def get_deezer_audio(title, artist):
    headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'}
    async with httpx.AsyncClient() as client:
        try:
            clean_title = title.split('(')[0].split('-')[0].strip()
            query = f'track:"{clean_title}" artist:"{artist}"'
            encoded_query = urllib.parse.quote(query)
            resp = await client.get(f"https://api.deezer.com/search?q={encoded_query}&limit=1", headers=headers, timeout=5.0)
            if resp.status_code == 200:
                data = resp.json()
                if data.get('data') and len(data['data']) > 0: return data['data'][0].get('preview')
        except: pass
        try:
            simple_query = f"{title} {artist}"
            encoded_query = urllib.parse.quote(simple_query)
            resp = await client.get(f"https://api.deezer.com/search?q={encoded_query}&limit=1", headers=headers, timeout=5.0)
            if resp.status_code == 200:
                data = resp.json()
                if data.get('data') and len(data['data']) > 0: return data['data'][0].get('preview')
        except: pass
    return None

async def run_scraper_job():
    logger.info("Running Scraper...")
    token = await get_spotify_token()
    items_to_process = []
    
    if token:
        logger.info("Fetching New Releases...")
        async with httpx.AsyncClient() as client:
            resp = await client.get("https://api.spotify.com/v1/browse/new-releases?limit=15", headers={"Authorization": f"Bearer {token}"})
            if resp.status_code == 200:
                albums = resp.json().get("albums", {}).get("items", [])
                for idx, album in enumerate(albums):
                    title = album["name"]
                    artist = album["artists"][0]["name"]
                    preview_url = await get_deezer_audio(title, artist)
                    if not preview_url: preview_url = await get_itunes_audio(title, artist)
                    if not preview_url: preview_url = "https://cdn.pixabay.com/download/audio/2022/05/27/audio_1808fbf07a.mp3"

                    items_to_process.append({
                        "external_id": album["id"], "title": title, "artist": artist, "preview_url": preview_url,
                        "thumbnail_url": album["images"][0]["url"] if album["images"] else None, "rank": idx + 1
                    })
                    await asyncio.sleep(0.2) 

    async with AsyncSessionLocal() as db:
        today = date.today()
        for item in items_to_process:
            res = await db.execute(select(Audio).where(Audio.external_id == item["external_id"]))
            audio = res.scalars().first()
            if not audio:
                audio = Audio(external_id=item["external_id"], title=item["title"], artist=item["artist"], preview_url=item["preview_url"], thumbnail_url=item["thumbnail_url"], first_seen=today)
                db.add(audio)
                await db.flush()
            else:
                if item["preview_url"] and "pixabay" not in item["preview_url"]: audio.preview_url = item["preview_url"]
            audio.last_seen = today
            audio.trend_score = (1 / max(item['rank'], 1)) * 0.8 + 0.2
            res_m = await db.execute(select(DailyMetric).where(DailyMetric.audio_id == audio.id, DailyMetric.date == today))
            if not res_m.scalars().first():
                db.add(DailyMetric(audio_id=audio.id, date=today, rank=item['rank'], trend_score=audio.trend_score))
        await db.commit()
        logger.info(f"Scrape Complete. Processed {len(items_to_process)} items.")

# --- Lifecycle & Routes ---
scheduler = AsyncIOScheduler()
@asynccontextmanager
async def lifespan(app: FastAPI):
    async with engine.begin() as conn: await conn.run_sync(Base.metadata.create_all)
    scheduler.add_job(run_scraper_job, 'interval', hours=24)
    scheduler.start()
    yield
    scheduler.shutdown()

app = FastAPI(lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_credentials=True, allow_methods=["*"], allow_headers=["*"])

@app.get("/api/top", response_model=List[AudioOut])
async def get_top(limit: int = 50, db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Audio).options(selectinload(Audio.metrics)).order_by(desc(Audio.created_at)).limit(limit))
    return res.scalars().all()

@app.get("/api/search", response_model=List[AudioOut])
async def search_global(q: str, db: AsyncSession = Depends(get_db)):
    token = await get_spotify_token()
    results = []
    if token and q:
        async with httpx.AsyncClient() as client:
            encoded_q = urllib.parse.quote(q)
            resp = await client.get(f"https://api.spotify.com/v1/search?q={encoded_q}&type=track&limit=10", headers={"Authorization": f"Bearer {token}"})
            if resp.status_code == 200:
                tracks = resp.json().get("tracks", {}).get("items", [])
                for track in tracks:
                    results.append({
                        "id": track["id"], "external_id": track["id"], "title": track["name"], "artist": track["artists"][0]["name"],
                        "source": "spotify", "thumbnail_url": track["album"]["images"][0]["url"] if track["album"]["images"] else None,
                        "preview_url": track["preview_url"], "trend_score": track["popularity"] / 100.0, "metrics": []
                    })
    return results

@app.get("/api/audio/{audio_id}", response_model=AudioOut)
async def get_detail(audio_id: str, db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Audio).where(Audio.id == audio_id).options(selectinload(Audio.metrics)))
    audio = res.scalars().first()
    if not audio: raise HTTPException(404)
    return audio

@app.post("/api/scrape/run")
async def trigger_scrape(bg: BackgroundTasks):
    bg.add_task(run_scraper_job)
    return {"status": "started"}

@app.post("/api/auth/register")
async def register(user: UserCreate, db: AsyncSession = Depends(get_db)):
    if (await db.execute(select(User).where(User.email == user.email))).scalars().first(): raise HTTPException(400, "Email exists")
    u = User(email=user.email, hashed_password=get_password_hash(user.password))
    db.add(u)
    await db.commit()
    return {"access_token": create_access_token({"sub": u.email}), "token_type": "bearer"}

@app.post("/api/auth/login", response_model=Token)
async def login(form: OAuth2PasswordRequestForm = Depends(), db: AsyncSession = Depends(get_db)):
    u = (await db.execute(select(User).where(User.email == form.username))).scalars().first()
    if not u or not verify_password(form.password, u.hashed_password): raise HTTPException(401)
    return {"access_token": create_access_token({"sub": u.email}), "token_type": "bearer"}

@app.get("/api/bookmarks", response_model=List[AudioOut])
async def get_bookmarks(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Audio).join(Bookmark).where(Bookmark.user_id == user.id).options(selectinload(Audio.metrics)))
    return res.scalars().all()

@app.post("/api/bookmarks")
async def add_bookmark(pl: dict, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    db.add(Bookmark(user_id=user.id, audio_id=pl["audio_id"]))
    try: await db.commit()
    except: await db.rollback()
    return {"status": "ok"}

@app.delete("/api/bookmarks/{aid}")
async def del_bookmark(aid: str, user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await db.execute(delete(Bookmark).where(Bookmark.user_id == user.id, Bookmark.audio_id == aid))
    await db.commit()
    return status.HTTP_204_NO_CONTENT