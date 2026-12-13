import asyncio

from aiogram import Bot, Dispatcher, F, Router
from aiogram.filters import CommandStart
from aiogram.types import KeyboardButton, Message, ReplyKeyboardMarkup, WebAppInfo
from aiogram.utils.token import TokenValidationError, validate_token
from asgiref.sync import sync_to_async
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from events.authentication import telegram_profile


async def allow_user(message):
    if message.chat.type != "private" or message.from_user is None:
        return
    base = message.from_user.model_dump()
    base["allows_write_to_pm"] = True
    await sync_to_async(telegram_profile)(base)


async def poll(token, url):
    router = Router()

    @router.message(CommandStart(), F.chat.type == "private")
    async def on_start(message: Message):
        await allow_user(message)
        keyboard = ReplyKeyboardMarkup(
            keyboard=[[KeyboardButton(text="Открыть афишу", web_app=WebAppInfo(url=url))]],
            resize_keyboard=True,
        )
        await message.answer("Открывайте афишу и планируйте участие в SYNAPSE.", reply_markup=keyboard)

    @router.message(F.write_access_allowed, F.chat.type == "private")
    async def on_permission(message: Message):
        await allow_user(message)

    dispatcher = Dispatcher()
    dispatcher.include_router(router)
    async with Bot(token) as bot:
        await dispatcher.start_polling(bot, close_bot_session=False)


class Command(BaseCommand):
    help = "Запускает Telegram-бота с командой /start."

    def handle(self, *args, **options):
        if settings.SYNAPSE_DEMO:
            raise CommandError("Для бота используйте обычную базу и SYNAPSE_DEMO=0.")
        if not settings.TELEGRAM_MINI_APP_URL.startswith("https://"):
            raise CommandError("Укажите HTTPS-адрес в TELEGRAM_MINI_APP_URL.")
        try:
            validate_token(settings.TELEGRAM_BOT_TOKEN)
        except TokenValidationError as exc:
            raise CommandError("Укажите TELEGRAM_BOT_TOKEN в окружении.") from exc
        asyncio.run(poll(settings.TELEGRAM_BOT_TOKEN, settings.TELEGRAM_MINI_APP_URL))
