import asyncio

from aiogram import Bot
from aiogram.exceptions import TelegramAPIError, TelegramForbiddenError, TelegramNetworkError, TelegramRetryAfter
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup
from aiogram.utils.token import TokenValidationError, validate_token
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from events.delivery import claim_next, mark_finished, queue_due
from events.models import Profile, Reminder
from events.teams import start_link

State = Reminder.State


async def deliver(token, item, chat_id):
    async with Bot(token) as bot:
        parameter = f"proposal_{item.proposal_id}" if item.proposal_id else f"event_{item.event_id}"
        link = start_link(parameter) if item.event_id or item.proposal_id else None
        markup = InlineKeyboardMarkup(inline_keyboard=[[
            InlineKeyboardButton(text="Открыть SYNAPSE", url=link),
        ]]) if link else None
        await bot.send_message(chat_id, item.message, reply_markup=markup)


class Command(BaseCommand):
    help = "Один проход очереди. Запускайте раз в минуту. В деморежиме пишет в журнал."

    def add_arguments(self, parser):
        parser.add_argument("--limit", type=int, default=100)

    def handle(self, *args, **options):
        demo = settings.SYNAPSE_DEMO
        if not demo and not settings.TELEGRAM_BOT_TOKEN:
            raise CommandError("Задайте TELEGRAM_BOT_TOKEN или явно включите SYNAPSE_DEMO.")
        if not demo:
            try:
                validate_token(settings.TELEGRAM_BOT_TOKEN)
            except TokenValidationError as exc:
                raise CommandError("Некорректный формат TELEGRAM_BOT_TOKEN.") from exc
        queue_due()
        processed = 0
        for _ in range(max(0, min(options["limit"], 500))):
            selected = claim_next(demo=demo)
            if selected is None:
                break
            processed += 1
            if selected is False:
                continue
            item, chat_id = selected
            try:
                asyncio.run(deliver(settings.TELEGRAM_BOT_TOKEN, item, chat_id))
            except TelegramForbiddenError:
                Profile.objects.filter(user_id=item.user_id).update(bot_can_message=False)
                mark_finished(item, State.FAILED)
            except (TelegramNetworkError, TimeoutError, OSError):
                mark_finished(item, State.UNKNOWN)
            except TelegramRetryAfter:
                mark_finished(item, State.PENDING)
                break
            except TelegramAPIError:
                mark_finished(item, State.FAILED)
            else:
                mark_finished(item, State.SENT)
        self.stdout.write(f"{'Демо. ' if demo else ''}Проверено записей: {processed}")
