from fastapi import FastAPI
from app.routers.reports import router as reports_router

app = FastAPI(
    title="SafeRoute API",
    description="Backend API for the SafeRoute application",
    version="1.0.0",
)

app.include_router(reports_router)

@app.get("/")
def home():
    return {"message": "Welcome to SafeRoute API"}

@app.get("/health")
def health_check():
    return {"status": "Backend is running"}