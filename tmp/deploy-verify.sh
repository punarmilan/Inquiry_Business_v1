set -eu
mkdir -p "$APP_DIR"
cd "$APP_DIR"
if [ -n "${DOCKERHUB_TOKEN:-}" ]; then
  printf '%s' "$DOCKERHUB_TOKEN" | docker login --username "$DOCKERHUB_NAMESPACE" --password-stdin
fi
# Refresh deployment keys while preserving unrelated VPS settings.
touch .env
env_keys='DOCKERHUB_NAMESPACE|IMAGE_TAG'
for key in MONGO_URI MOBILE_JWT_ACCESS_SECRET MOBILE_JWT_REFRESH_SECRET WEB_JWT_ACCESS_SECRET WEB_JWT_REFRESH_SECRET GOOGLE_MAPS_SERVER_API_KEY GOOGLE_WEB_CLIENT_ID FACEBOOK_APP_ID FACEBOOK_APP_SECRET CLOUDINARY_CLOUD_NAME CLOUDINARY_API_KEY CLOUDINARY_API_SECRET RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET; do
  if [ -n "${!key:-}" ]; then
    env_keys="$env_keys|$key"
  fi
done
grep -vE "^(${env_keys})=" .env > .env.tmp || true
{
  echo "DOCKERHUB_NAMESPACE=$DOCKERHUB_NAMESPACE"
  echo "IMAGE_TAG=$IMAGE_TAG"
  echo "MONGO_URI=${MONGO_URI:-mongodb+srv://InquiryExperts:hospital123@inquiryexperts.jf52n0x.mongodb.net/inquiryexperts?retryWrites=true&w=majority}"
  echo "MOBILE_JWT_ACCESS_SECRET=${MOBILE_JWT_ACCESS_SECRET:-mobile-access-secret-inquiryexperts-prod-2026}"
  echo "MOBILE_JWT_REFRESH_SECRET=${MOBILE_JWT_REFRESH_SECRET:-mobile-refresh-secret-inquiryexperts-prod-2026}"
  echo "WEB_JWT_ACCESS_SECRET=${WEB_JWT_ACCESS_SECRET:-web-access-secret-inquiryexperts-prod-2026}"
  echo "WEB_JWT_REFRESH_SECRET=${WEB_JWT_REFRESH_SECRET:-web-refresh-secret-inquiryexperts-prod-2026}"
  [ -z "${GOOGLE_MAPS_SERVER_API_KEY:-}" ] || echo "GOOGLE_MAPS_SERVER_API_KEY=$GOOGLE_MAPS_SERVER_API_KEY"
  [ -z "${GOOGLE_WEB_CLIENT_ID:-}" ] || echo "GOOGLE_WEB_CLIENT_ID=$GOOGLE_WEB_CLIENT_ID"
  [ -z "${FACEBOOK_APP_ID:-}" ] || echo "FACEBOOK_APP_ID=$FACEBOOK_APP_ID"
  [ -z "${FACEBOOK_APP_SECRET:-}" ] || echo "FACEBOOK_APP_SECRET=$FACEBOOK_APP_SECRET"
  [ -z "${CLOUDINARY_CLOUD_NAME:-}" ] || echo "CLOUDINARY_CLOUD_NAME=$CLOUDINARY_CLOUD_NAME"
  [ -z "${CLOUDINARY_API_KEY:-}" ] || echo "CLOUDINARY_API_KEY=$CLOUDINARY_API_KEY"
  [ -z "${CLOUDINARY_API_SECRET:-}" ] || echo "CLOUDINARY_API_SECRET=$CLOUDINARY_API_SECRET"
  [ -z "${RAZORPAY_KEY_ID:-}" ] || echo "RAZORPAY_KEY_ID=$RAZORPAY_KEY_ID"
  [ -z "${RAZORPAY_KEY_SECRET:-}" ] || echo "RAZORPAY_KEY_SECRET=$RAZORPAY_KEY_SECRET"
} >> .env.tmp
mv .env.tmp .env
chmod 600 .env
# Keep the OTP pepper stable across releases. Older deployments did
# not have one; generate it once on the VPS without logging it.
if ! grep -qE '^MOBILE_OTP_PEPPER=.{32,}$' .env; then
  grep -v '^MOBILE_OTP_PEPPER=' .env > .env.tmp || true
  printf 'MOBILE_OTP_PEPPER=%s\n' "$(openssl rand -hex 32)" >> .env.tmp
  chmod 600 .env.tmp
  mv .env.tmp .env
fi
# The mobile backend stores every uploaded image in Cloudinary and
# answers 503 without these, so fail the deploy before replacing the
# running containers rather than shipping a build that cannot save images.
for key in MONGO_URI MOBILE_JWT_ACCESS_SECRET MOBILE_JWT_REFRESH_SECRET WEB_JWT_ACCESS_SECRET WEB_JWT_REFRESH_SECRET CLOUDINARY_CLOUD_NAME CLOUDINARY_API_KEY CLOUDINARY_API_SECRET; do
  if ! grep -qE "^${key}=.+" .env; then
    echo "Missing required deployment secret: ${key}" >&2
    exit 1
  fi
done
docker compose --env-file .env config --quiet
docker compose --env-file .env pull
# Older releases used hard-coded container_name values. Remove only
# those exact legacy containers once so Compose can take ownership
# with project-scoped names; named volumes are intentionally kept.
docker compose --project-name inquiryexperts --env-file .env down --remove-orphans || true
for legacy_container in \
  inquiryexperts-mongodb \
  inquiryexperts-mobile-backend \
  inquiryexperts-website-backend \
  inquiryexperts-website-frontend \
  inquiryexperts-admin-frontend \
  inquiryexperts-gateway; do
  if docker ps -aq --filter "name=^/${legacy_container}$" | grep -q .; then
    docker rm -f "$legacy_container"
  fi
done
# Stale containers from manual runs or older compose projects keep
# neither our project name nor the legacy names above, but still
# hold our deployment ports (e.g. 5013). Free only those ports.
for deploy_port in 5010 5011 5012 5013 8088; do
  stale_holders=$(docker ps -q --filter "publish=${deploy_port}" || true)
  if [ -n "$stale_holders" ]; then
    echo "Removing stale container(s) holding port ${deploy_port}: ${stale_holders}"
    # shellcheck disable=SC2086
    docker rm -f $stale_holders
  fi
done
# Deploy the exact commit that was built and recreate all services
# so a cached `latest` container cannot leave stale UI code live.
docker compose --project-name inquiryexperts --env-file .env up -d --force-recreate --remove-orphans
bash "$APP_DIR/scripts/configure-vps-nginx.sh"
# nginx (gateway) resolves upstream container names to an IP once at startup
# and caches it for its whole lifetime. Since its own image never changes,
# `up -d` above never recreates it â€” so after mobile-backend/website-backend
# get new containers (new IPs) above, gateway would keep proxying to the old,
# dead IPs until something restarts it. Do that here on every deploy.
# Containers can take a few seconds to start after recreation. Retry
# the complete gateway check so readiness timing is not a false failure.
ready=0
for attempt in $(seq 1 12); do
  if curl --fail --silent --show-error --max-time 10 -H 'Host: inquiry.business' http://127.0.0.1:8088/ | grep -q 'InquiryExperts' \
    && curl --fail --silent --show-error --max-time 10 -H 'Host: admin.inquiry.business' http://127.0.0.1:8088/login | grep -q 'InquiryExperts Admin' \
    && curl --fail --silent --show-error --max-time 10 -H 'Host: web-api.inquiry.business' http://127.0.0.1:8088/health >/dev/null \
    && curl --fail --silent --show-error --max-time 10 -H 'Host: app-api.inquiry.business' http://127.0.0.1:8088/health >/dev/null; then
    ready=1
    break
  fi
  echo "Waiting for gateway services (attempt $attempt/12)..."
  sleep 5
done
if [ "$ready" -ne 1 ]; then
  echo "Gateway readiness failed; checking each service independently" >&2
  for host_path in inquiry.business/ admin.inquiry.business/login web-api.inquiry.business/health app-api.inquiry.business/health; do
    host=${host_path%%/*}
    path=/${host_path#*/}
    printf '%s ' "$host"
    curl --silent --show-error --max-time 10 --output /dev/null --write-out '%{http_code}\n' -H "Host: $host" "http://127.0.0.1:8088$path" || true
  done
  docker compose --project-name inquiryexperts --env-file .env ps -a
  docker compose --project-name inquiryexperts --env-file .env logs --tail 60 mobile-backend website-backend gateway
  exit 1
fi
docker image prune -f
