# S.Y.N.A.P.S.E.

Агрегатор IT-мероприятий Москвы. Курсовой проект команды МАИ.

Сервер Django находится в `backend/`. API описан в [контракте для фронтенда](contracts/README.md) и [OpenAPI](contracts/openapi.yaml).

## Локальный запуск на macOS или Linux

Понадобится Python 3.12. Выполните из корня репозитория.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
export SYNAPSE_DEMO=1
python manage.py migrate --noinput
python manage.py seed_demo
python dev.py
```

Команда `dev.py` сама применяет миграции перед запуском. Демо-каталог и четыре роли используют отдельную базу `db.demo.sqlite3`. Каталог доступен на http://127.0.0.1:8000/api/v1/events/.

На Windows в PowerShell используйте `py -3.12 -m venv .venv`, `.\.venv\Scripts\Activate.ps1` и `$env:SYNAPSE_DEMO = "1"`. Если PowerShell запрещает сценарий активации, запускайте команды с `.\.venv\Scripts\python.exe` вместо `python`. Windows-прогон выполняется на машине участника.

## Редактор, импорт и запросы к БД

1. Создайте редактора командой `python manage.py createsuperuser` и откройте http://127.0.0.1:8000/admin/.
2. Добавьте источник в `Sources`, задайте его `slug`.
3. Импортируйте JSON или CSV. Формат полей описан в [контракте](contracts/README.md#формат-импорта).
4. В `Event origins` просмотрите кандидаты и данные. Действие «Подтвердить, связать с совпадением и опубликовать» публикует событие или добавляет ссылку к уже существующему. Другое действие сохраняет совпадение как самостоятельную карточку.

```bash
python manage.py import_events input.json --source source-a
python manage.py import_events input.csv --source source-b
python manage.py list_events --format offline --price-max 0
python manage.py show_event_sources 1
python manage.py test events.tests
```

В деморежиме можно прогнать планировщик командой `python manage.py send_notifications`. Доставка в Telegram в этом режиме заменяется состоянием `demo` для пользователей, включивших напоминания.

## Подключение Telegram и развёртывание

Храните настройки в переменных окружения или в локальном `.env` по [образцу](.env.example). Для общего HTTPS-домена нужны `DJANGO_DEBUG=0`, `SYNAPSE_DEMO=0`, `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME` и `TELEGRAM_MINI_APP_URL`. Сгенерируйте ключ Django на сервере.

```bash
python manage.py shell -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
python manage.py migrate --noinput
python manage.py collectstatic --noinput
python manage.py runbot
```

Разместите собранный клиент и `/api/v1/` на одном HTTPS-домене. Пример для локального Vite-прокси есть в контракте. Для публичного сервера используйте WSGI или ASGI и прокси, который обслуживает собранный клиент и статику админки. Установите `DJANGO_TRUST_PROXY=1` только если доверенный прокси перезаписывает `X-Forwarded-Proto`. Закройте прямой внешний доступ к Django.

Укажите HTTPS-адрес в BotFather для Main Mini App. Процесс `runbot` отвечает на `/start`. Запускайте `python manage.py send_notifications` раз в минуту. Перед демонстрацией проверьте вход и личное сообщение с реальным тестовым ботом.

## Приёмка

Серверные тесты покрывают вход с CSRF, локальный импорт, фильтрацию, права доступа и командное голосование, экспорт календаря, очередь уведомлений и часть дополнительных сценариев. Для совместной приёмки нужны клиент Гора, реальный токен тестового бота и HTTPS-адрес. В демо-пакете используются синтетические записи и адреса `example.com`. Пользовательский прогон и результаты Telegram-доставки фиксируются отдельно.

## Автосбор московских событий

Установите зависимости из requirements.txt и проверьте доступность curl в PATH.
В том же окружении и с той же базой, что у сервера, выполните
`python manage.py sync_events` для одного прохода или
`python manage.py sync_events --watch` для запуска отдельного процесса.
Он сразу читает [календарь ICT2GO](https://ict2go.ru/events/?region=4),
затем повторяет сбор каждые 6 часов. При недоступности календаря повтор через 15 минут.
После остановки процесса его нужно запустить снова. В деморежиме задайте SYNAPSE_DEMO=1.

Новые подходящие карточки публикуются автоматически. Совпадения по ссылке или
нормализованному названию в тот же день пропускаются. Изменения опубликованных
карточек смотрите в Event origins в админке. Пропажа события из списка источника
не считается отменой. Цены и доступность регистрации уточняйте у организатора.
