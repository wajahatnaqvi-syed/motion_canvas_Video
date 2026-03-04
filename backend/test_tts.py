import asyncio
from services.tts_service import generate_narration

async def main():
    slides = ["Hello world, this is a test."]
    files, durs, master = await generate_narration(slides)
    print("Files:", files)
    print("Durations:", durs)
    print("Master:", master)

asyncio.run(main())
