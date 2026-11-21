import uvicorn
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.database import init_db, DB_PATH
from backend.seed import seed_database
from backend.routers import auth, hospitals, branches, specialities, doctors, schedules, appointments, notifications, assignments

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Ensure database is initialized on startup
    if not DB_PATH.exists():
        print(f"[STARTUP] Initializing SQLite database at: {DB_PATH}")
        seed_database()
    else:
        init_db()
    yield

app = FastAPI(
    title="CANTO Health Flow — Local Backend API",
    description="100% Local multi-hospital healthcare platform powered by FastAPI & SQLite.",
    version="1.0.0",
    lifespan=lifespan
)

# Enable CORS for local React/Vite development server
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "*"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register API Routers
app.include_router(auth.router)
app.include_router(hospitals.router)
app.include_router(branches.router)
app.include_router(specialities.router)
app.include_router(doctors.router)
app.include_router(schedules.router)
app.include_router(assignments.router)
app.include_router(appointments.router)
app.include_router(notifications.router)

@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "service": "CANTO Health Flow Local Backend",
        "database": "SQLite (WAL mode)",
        "persistence": "Persistent disk storage",
        "version": "1.0.0"
    }

if __name__ == "__main__":
    print("[SERVER] Starting CANTO Health Flow Backend on http://localhost:8000...")
    uvicorn.run("backend.main:app", host="0.0.0.0", port=8000, reload=True)
