from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from app.config import get_settings
from app.api.routes.resume import router as resume_router
from app.api.routes.interview import router as interview_router
from app.api.routes.profile import router as profile_router
from app.api.routes.mcq import router as mcq_router

settings = get_settings()

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    debug=settings.debug,
)

# Centralized CORS configuration for development origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.middleware("http")
async def add_no_cache_headers(request, call_next):
    response = await call_next(request)
    path = request.url.path
    if path.startswith("/js/") or path.startswith("/css/") or path.endswith(".html") or path == "/":
        response.headers["Cache-Control"] = "no-cache, no-store, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response

# Mount application routers
app.include_router(resume_router)
app.include_router(interview_router)
app.include_router(profile_router)
app.include_router(mcq_router)


@app.get("/health", tags=["Health"])
async def health():
    """Root health check endpoint."""
    return {"status": "ok"}


@app.get("/api/health", tags=["Health"])
async def api_health():
    """API health check endpoint."""
    return {"status": "ok"}


@app.get("/api/config", tags=["Configuration"])
async def get_public_config():
    """Public frontend configuration for Supabase integration."""
    return {
        "supabaseUrl": settings.supabase_url,
        "supabaseAnonKey": settings.supabase_anon_key,
    }


from fastapi.responses import FileResponse, RedirectResponse

# Mount public directory for static asset and page serving
public_dir = Path(__file__).resolve().parent.parent.parent / "public"

@app.get("/dashboard", tags=["Navigation"])
async def get_dashboard():
    """Serves the guarded dashboard page, redirecting unauthenticated users to login."""
    dashboard_file = public_dir / "dashboard.html"
    if dashboard_file.exists():
        return FileResponse(dashboard_file)
    return RedirectResponse(url="/login.html?redirect=/dashboard")

if public_dir.exists():
    app.mount("/", StaticFiles(directory=str(public_dir), html=True), name="static")

