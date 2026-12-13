#!/bin/sh
set -e

# This entrypoint needs a shell: it renders the nginx configuration from
# environment variables (API_SERVER, API_PORT, UI_PORT, UI_PATH, BASE_URL,
# LEGACY_MODE and the proxy timeouts) with envsubst, because nginx cannot read
# environment variables in its configuration. It then hands over to the nginx
# image's own entrypoint. It does not modify the files under /var/www.
# When /etc/nginx/conf.d/default.nginx.conf is mounted (as the Helm chart
# does), the template is not rendered.

# Set document root based on LEGACY_MODE (run with -e LEGACY_MODE=true for legacy UI)
if [ "$LEGACY_MODE" = "true" ] || [ "$LEGACY_MODE" = "1" ] || [ "$LEGACY_MODE" = "yes" ]; then
    export NGINX_ROOT=/var/www/legacy
    echo "Serving legacy UI from $NGINX_ROOT"
else
    export NGINX_ROOT=/var/www
    echo "Serving default UI from $NGINX_ROOT"
fi

if [ ! -e /etc/nginx/conf.d/default.nginx.conf ]; then
    # Default when unset or empty (e.g. a deployment overriding env).
    : "${INFERENCE_PROXY_READ_TIMEOUT:=300s}"
    export INFERENCE_PROXY_READ_TIMEOUT
    envsubst '$API_PORT $API_SERVER $UI_PORT $NGINX_ROOT $UI_PATH $BASE_URL $PROXY_CONNECT_TIMEOUT $PROXY_SEND_TIMEOUT $PROXY_READ_TIMEOUT $INFERENCE_PROXY_READ_TIMEOUT' \
        < /etc/nginx/conf.d/default.nginx.conf.template \
        > /etc/nginx/conf.d/default.nginx.conf
fi
echo "Starting OpenCost UI version $VERSION ($HEAD)"

# Run the parent (nginx) container's entrypoint script
exec /docker-entrypoint.sh "$@"
