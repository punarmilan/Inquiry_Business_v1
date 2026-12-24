"""Validate resolved candidate settings without printing values."""

import json
import re
import sys
from urllib.parse import urlsplit


def check():
    mongo_host, mongo_db, otp_url, ollama_url = sys.argv[1:]
    model = json.load(sys.stdin)
    services = model["services"]
    if model["name"] != "inquiryexperts-upgrade-candidate":
        raise ValueError()
    if set(services) != {"mobile-backend", "website-backend", "redis", "redis-ratelimit"}:
        raise ValueError()
    cache_password = services["redis"]["environment"]["REDIS_PASSWORD"]
    limit_password = services["redis-ratelimit"]["environment"]["REDIS_PASSWORD"]
    if min(len(cache_password), len(limit_password)) < 24 or cache_password == limit_password:
        raise ValueError()
    for name, service in services.items():
        if not re.fullmatch(r"[^\s]+@sha256:[0-9a-f]{64}", service["image"]):
            raise ValueError()
        if name.startswith("redis"):
            if service.get("ports"):
                raise ValueError()
            continue
        ports = service["ports"]
        if len(ports) != 1 or ports[0]["host_ip"] != "127.0.0.1":
            raise ValueError()
        env = service["environment"]
        uri = urlsplit(env["MONGO_URI"])
        if (uri.scheme, uri.hostname, uri.path) != ("mongodb+srv", mongo_host, "/" + mongo_db):
            raise ValueError()
        if uri.port or uri.fragment or not uri.username or not uri.password:
            raise ValueError()
    mobile = services["mobile-backend"]["environment"]
    online_payments = str(mobile.get("ONLINE_PAYMENTS_ENABLED", "false")).strip().lower() == "true"
    if online_payments and not re.fullmatch(r"rzp_test_[A-Za-z0-9]+", mobile["RAZORPAY_KEY_ID"]):
        raise ValueError()
    if mobile["OTP_DELIVERY_PROVIDER"] != "webhook" or mobile["OTP_WEBHOOK_URL"] != otp_url:
        raise ValueError()
    if mobile["OLLAMA_BASE_URL"] != ollama_url:
        raise ValueError()


try:
    check()
except (KeyError, ValueError, TypeError, AttributeError):
    sys.exit("Candidate configuration failed isolation validation")
print("Candidate configuration passed isolation validation")
