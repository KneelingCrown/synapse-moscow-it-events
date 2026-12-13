import unicodedata


def normalize(value):
    return " ".join(unicodedata.normalize("NFKC", value or "").casefold().split())
