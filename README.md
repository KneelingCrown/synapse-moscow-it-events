# synapse-moscow-it-events

Стартовый Django-проект агрегатора IT-мероприятий Москвы для Telegram Mini App.

## Локальный запуск

Из корня репозитория в терминале macOS или Linux выполните команды ниже. Понадобится Python 3.12.

```bash
python3.12 -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python manage.py migrate
python manage.py runserver
```

Первая команда миграции создаст локальную базу SQLite. Стартовая страница доступна по адресу http://127.0.0.1:8000/.

Для входа в админку по адресу http://127.0.0.1:8000/admin/ создайте локального администратора командой `python manage.py createsuperuser`.

При отключении режима отладки через `DJANGO_DEBUG=0` задайте секретный ключ через переменную окружения `DJANGO_SECRET_KEY`.
