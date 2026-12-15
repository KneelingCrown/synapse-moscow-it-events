"""Extract admission fees from event pages. Keep editor prices authoritative."""
import json
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime
from urllib.parse import urlsplit

from bs4 import BeautifulSoup
from django.utils import timezone

from .models import Event

# Registration URLs come from external feeds. Only fetch known HTTPS origins.
HOSTS = set("""
www.cnconf.ru conferos.ru esresforum.ru future-talks.tech writeconf.ru uxuiconf.ru
conf.a-mor.ru www.comnews-conferences.ru ибкво.рф regevent.1c.ru ict2go.ru
airi.net forumifin.ru ocs-forum.ru finservforum.ru transportforum.ru forum.aeronext.ru
moscowdjango.timepad.ru smartcongress.ru forumsmartcity.ru cyberdom.moscow
""".split())
MONEY = r"(\d{1,3}(?: \d{3})+|\d{1,9})\s*(?:₽|руб(?:лей|ля|ль)?\b)"
MONTHS = "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split()


def rub(amount):
    return f"{amount:,} ₽".replace(",", " ")


def number(value):
    return int(value.replace(" ", ""))


def tariffs(items, note=""):
    lowest = min(items.values())
    details = " · ".join(f"{key} — {rub(value)}" for key, value in items.items())
    return lowest, "от " + rub(lowest), (details + ". " + note).strip()


def parse_text(text, today, event_day):
    text = " ".join(text.split())
    lower = text.lower()
    # Restrict the rate to its audience, even if the free option appears first.
    paid = re.search(r"платно " + MONEY + r" для представителей ит и консалтинговых компаний", lower)
    if paid and "бесплатно для представителей заказчиков" in lower:
        return mixed(number(paid[1]), "ИТ- и консалтинговые компании")
    paid = re.search(r"стоимость участия для представителей ит-компаний, телеком и консалтинговых компаний " + MONEY, lower)
    if paid and "для представителей заказчиков является бесплатным" in lower:
        return mixed(number(paid[1]), "ИТ-компании, телеком и консалтинг")

    tickets = {}
    for match in re.finditer(r"(онлайн|офлайн) билет [^₽]{0,90}?для (физлиц|юрлиц) " + MONEY, lower):
        amount = number(match[3])
        schedule = lower[match.end():].split("купить", 1)[0][:300]
        for day, month, value in re.findall(r"с (\d\d)\.(\d\d) " + MONEY, schedule):
            if (event_day.year, int(month), int(day)) <= (today.year, today.month, today.day):
                amount = number(value)
        tickets[f"{match[1].capitalize()} для {match[2]}"] = amount
    if tickets:
        return tariffs(tickets)

    if "стоимость билетов стандарт" in lower and "online трансляция форума" in lower:
        block = lower.split("стоимость билетов стандарт", 1)[1]
        amounts = re.findall(r"ндс \d+% /" + MONEY + " " + MONEY, block)
        if len(amounts) == 3:
            until = re.search(r"цены действительны до (\d+) (\w+)", lower)
            if until and until[2] in MONTHS:
                month = MONTHS.index(until[2]) + 1
                year = event_day.year - int(month > event_day.month)
                if today > date(year, month, int(until[1])):
                    return None
            return tariffs(dict(zip(("Стандарт", "VIP", "Онлайн"), [number(v) for _, v in amounts])),
                           until[0].capitalize() + "." if until else "")

    offers = re.findall(r"цена до (\d+) (\w+) включительно " + MONEY + " " + MONEY, lower)
    if len(offers) == 4 and "vip experience" in lower and "future talks" in lower:
        day, month = offers[0][:2]
        if month in MONTHS and today <= date(event_day.year, MONTHS.index(month) + 1, int(day)):
            return tariffs(dict(zip(("Start", "Smart", "Business", "VIP"), [number(v) for *_, v in offers])),
                           f"До {day} {month} включительно.")

    if "сумма регистрационного взноса" in lower and "без учёта ндс" in lower:
        for day, month, year, value in re.findall(r"при оплате до (\d+) (\w+) (\d{4}) г\. " + MONEY, lower):
            if month in MONTHS and today < date(int(year), MONTHS.index(month) + 1, int(day)):
                return number(value), "от " + rub(number(value)), f"Офлайн, без НДС при оплате до {day} {month} {year} г."
    packages = re.findall(r"пакет (стандарт(?: pro)?|премиум(?: pro)?) [\d ]+\+ ндс " + MONEY, lower)
    deadline = re.search(r"участникам до (\d{2}\.\d{2}\.\d{4})", lower)
    if packages and deadline and today <= datetime.strptime(deadline[1], "%d.%m.%Y").date():
        return tariffs({name.title(): number(price) for name, price in packages},
                       f"Без НДС. Предложение до {deadline[1]}.")
    operators = re.search(r"цена участия для операторов связи " + MONEY, lower)
    others = re.search(r"не являющихся операторами связи " + MONEY, lower)
    if operators and others:
        return None, "По категории", (f"Операторы связи — {rub(number(operators[1]))} по раннему тарифу. "
                                      f"Другие организации — {rub(number(others[1]))}. Уточните срок ранней оплаты.")
    if "делегатское участие представителей органов государственной власти" in lower and "участие платное" in lower:
        return None, "По категории", "Госорганы, промышленные предприятия, НИИ и вузы — бесплатно. ИБ-компании, разработчики и интеграторы АСУ ТП — платно."
    if "для просмотра онлайн-трансляции бесплатно для всех" in lower:
        return None, "Онлайн бесплатно", "Трансляция бесплатна по регистрации. Условия очного участия зависят от категории участника."

    if re.search(r"(?:участие|билет|вход) (?:бесплатн\w* )?для ", lower) and "бесплат" in lower:
        return None
    fixed = re.findall(r"(?:стоимость (?:участия|билета)|цена билета)\s*[:—-]?\s*" + MONEY, lower)
    if (len(fixed) == 1 and len(re.findall(MONEY, lower)) == 1
            and not re.search(r"бесплат|за (?:команду|группу)|доплат|без ндс", lower)):
        return number(fixed[0]), "", ""
    if not re.search(MONEY, lower) and not re.search(r"платн\w* для|для (?:представителей|участников|студентов)|только для|взнос", lower):
        if re.search(r"(?:вход свободный|участие бесплатно(?:е)?|вход бесплатный)(?:[.!]|$)", lower):
            return 0, "", ""
    return None


def mixed(amount, audience):
    return None, f"Бесплатно / {rub(amount)}", f"Заказчики — бесплатно после подтверждения. {audience} — {rub(amount)} за человека."


def extract(html, today, event_day):
    soup = BeautifulSoup(html, "html.parser")
    result = parse_text(soup.get_text(" ", strip=True), today, event_day)
    if result:
        return result
    for script in soup.select('script[type="application/ld+json"]'):
        try:
            event = json.loads(script.get_text())
        except ValueError:
            continue
        if not isinstance(event, dict) or event.get("@type") != "Event":
            continue
        if str(event.get("startDate", ""))[:10] != event_day.isoformat():
            continue
        offer = event.get("offers")
        if isinstance(offer, dict) and offer.get("priceCurrency") == "RUB":
            value = str(offer.get("price"))
            if re.fullmatch(r"\d{1,9}(?:\.00?)?", value):
                return int(float(value)), "", ""
    return None


def download(url):
    address = urlsplit(url)
    if address.scheme != "https" or address.netloc not in HOSTS or "\\" in url:
        return None
    target = address._replace(netloc=address.netloc.encode("idna").decode(), fragment="").geturl()
    response = subprocess.run(
        ["curl", "-q", "-g", "--compressed", "-fsS", "--max-time", "10",
         "--max-filesize", "4500000", target], capture_output=True, timeout=14,
    )
    if response.returncode or not response.stdout:
        raise OSError("Страница регистрации недоступна")
    return response.stdout


def refresh_prices(log):
    events = Event.objects.filter(status="published", starts_at__gt=timezone.now(), origins__source__demo=False).distinct()
    today = timezone.localdate()

    def read(event):
        try:
            html = download(event.registration_url)
            if html:
                result = extract(html, today, timezone.localdate(event.starts_at))
                if result:
                    return result
        except (ValueError, OSError, subprocess.TimeoutExpired) as error:
            log(f"Цена #{event.pk}: {error}")
        return parse_text(event.description, today, timezone.localdate(event.starts_at))

    pending = [e for e in events if e.price is None or e.price_info]
    updated = 0
    with ThreadPoolExecutor(max_workers=3) as pool:
        for event, result in zip(pending, pool.map(read, pending)):
            if result is None:
                if event.price_info and event.price_info.get("checked") != today.isoformat():
                    Event.objects.filter(pk=event.pk, price_info=event.price_info, price=event.price).update(price=None, price_info={})
                continue
            amount, label, details = result
            info = {"checked": today.isoformat(), "label": label, "details": details, "url": event.registration_url}
            if (amount, info) != (event.price, event.price_info):
                updated += Event.objects.filter(
                    pk=event.pk, registration_url=event.registration_url, price=event.price,
                    price_info=event.price_info,
                ).update(price=amount, price_info=info)
    return updated
