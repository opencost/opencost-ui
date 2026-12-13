#!/bin/sh
set -e

# Escape replacement text for sed ("&" has special meaning)
escape_sed_replacement() {
    printf '%s' "$1" | sed 's/&/\\&/g'
}

replace_placeholder_in_js() {
    placeholder="$1"
    replacement="$2"

    js_files=$(find "$WWW_ROOT" -type f -name "*.js" 2>/dev/null)
    [ -z "$js_files" ] && return 0

    escaped_replacement=$(escape_sed_replacement "$replacement")
    printf '%s\n' "$js_files" | while IFS= read -r file; do
        sed -i "s^${placeholder}^${escaped_replacement}^g" "$file"
    done
}

# Set document root based on LEGACY_MODE (run with -e LEGACY_MODE=true for legacy UI)
if [ "$LEGACY_MODE" = "true" ] || [ "$LEGACY_MODE" = "1" ] || [ "$LEGACY_MODE" = "yes" ]; then
    export NGINX_ROOT=/var/www/legacy
    WWW_ROOT=/var/www/legacy
    echo "Serving legacy UI from $WWW_ROOT"
else
    export NGINX_ROOT=/var/www
    WWW_ROOT=/var/www
    echo "Serving default UI from $WWW_ROOT"
fi

# Copy build output to /var/www if present (Dockerfile.cross flow)
if [ -d /opt/ui/dist ]; then
    cp -rv /opt/ui/dist/* "$WWW_ROOT"
fi

# Replace placeholders in all .js files (including assets/*.js)
if [ -n "$BASE_URL_OVERRIDE" ]; then
    echo "running with BASE_URL=${BASE_URL_OVERRIDE}"
    replace_placeholder_in_js "{PLACEHOLDER_BASE_URL}" "$BASE_URL_OVERRIDE"
else
    echo "running with BASE_URL=${BASE_URL}"
    replace_placeholder_in_js "{PLACEHOLDER_BASE_URL}" "$BASE_URL"
fi

if [ -n "$OPENCOST_FOOTER_CONTENT" ]; then
    replace_placeholder_in_js "PLACEHOLDER_FOOTER_CONTENT" "$OPENCOST_FOOTER_CONTENT"
else
    replace_placeholder_in_js "PLACEHOLDER_FOOTER_CONTENT" "OpenCost version: $VERSION ($HEAD)"
fi

# Custom aggregation options: JSON object (map string:string), e.g. {"Label: team":"label:team"}
if [ -n "$CUSTOM_AGGREGATION_OPTIONS" ]; then
    echo "injecting CUSTOM_AGGREGATION_OPTIONS"
    esc=$(printf '%s' "$CUSTOM_AGGREGATION_OPTIONS" | sed 's/\\/\\\\/g; s/"/\\"/g')
    replace_placeholder_in_js "PLACEHOLDER_CUSTOM_AGGREGATIONS" "$esc"
fi

if [ ! -e /etc/nginx/conf.d/default.nginx.conf ]; then
    # Default when unset or empty (e.g. a deployment overriding env).
    : "${INFERENCE_PROXY_READ_TIMEOUT:=300s}"
    export INFERENCE_PROXY_READ_TIMEOUT

    # Exit unless $2 (named $1) is the absolute path of a readable regular
    # file. nginx resolves relative paths against its own prefix, not the
    # working directory, and loads the UI certificate and key only when a
    # TLS connection needs them, so a directory or relative path would only
    # fail later.
    # -f follows symlinks, as in a mounted Kubernetes Secret.
    require_file() {
        case "$2" in
            *[!A-Za-z0-9._/-]*)
                echo "error: $1 may only contain letters, digits, '.', '_', '-' and '/'" >&2
                exit 1 ;;
            /*) ;;
            *)
                echo "error: $1 ($2) must be an absolute path" >&2
                exit 1 ;;
        esac
        if [ ! -f "$2" ] || [ ! -r "$2" ]; then
            echo "error: $1 ($2) is not a readable file" >&2
            exit 1
        fi
    }

    # TLS snippets for the template's include. The directory sits under
    # conf.d, which must already be writable for the rendered config below,
    # and is created only when TLS or API_SCHEME=https is set. Its files do
    # not match nginx.conf's "include /etc/nginx/conf.d/*.conf".
    tls_dir=/etc/nginx/conf.d/opencost-ui.d
    if [ -d "$tls_dir" ]; then
        rm -f "$tls_dir"/*.conf
    fi

    # TLS 1.2 cipher suites: Mozilla's "intermediate" configuration, from
    # guidelines version 6.0 (docs/guidelines/latest.json in
    # github.com/mozilla/ssl-config-generator). TLS 1.3 suites are set
    # separately by OpenSSL and are not affected.
    tls12_ciphers=ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305

    # Optional HTTPS: with both TLS_CERT_FILE and TLS_KEY_FILE set, UI_PORT
    # serves HTTPS only. nginx checks the files for changes at most every 60s,
    # so a rotated certificate is used without a restart.
    UI_LISTEN_SSL=""
    if [ -n "$TLS_CERT_FILE" ] || [ -n "$TLS_KEY_FILE" ]; then
        if [ -z "$TLS_CERT_FILE" ] || [ -z "$TLS_KEY_FILE" ]; then
            echo "error: set both TLS_CERT_FILE and TLS_KEY_FILE, or neither" >&2
            exit 1
        fi
        require_file TLS_CERT_FILE "$TLS_CERT_FILE"
        require_file TLS_KEY_FILE "$TLS_KEY_FILE"
        UI_LISTEN_SSL=" ssl"
        mkdir -p "$tls_dir"
        {
            echo 'ssl_certificate $ui_tls_certificate;'
            echo 'ssl_certificate_key $ui_tls_certificate_key;'
            echo 'ssl_certificate_cache max=4 valid=60s;'
            echo 'ssl_protocols TLSv1.2 TLSv1.3;'
            echo "ssl_ciphers $tls12_ciphers;"
        } > "$tls_dir/tls.conf"
        echo "Serving HTTPS on port $UI_PORT"
    fi
    export UI_LISTEN_SSL TLS_CERT_FILE TLS_KEY_FILE

    # API_SCHEME=https proxies to an API that serves HTTPS. Set API_CA_FILE to
    # a CA bundle to verify the API's certificate for the name API_SERVER.
    : "${API_SCHEME:=http}"
    export API_SCHEME
    case "$API_SCHEME" in
        http) ;;
        https)
            mkdir -p "$tls_dir"
            {
                echo "proxy_ssl_server_name on;"
                echo "proxy_ssl_name $API_SERVER;"
                echo "proxy_ssl_protocols TLSv1.2 TLSv1.3;"
                echo "proxy_ssl_ciphers $tls12_ciphers;"
                if [ -n "$API_CA_FILE" ]; then
                    require_file API_CA_FILE "$API_CA_FILE"
                    echo "proxy_ssl_verify on;"
                    echo "proxy_ssl_verify_depth 3;"
                    echo "proxy_ssl_trusted_certificate $API_CA_FILE;"
                fi
            } > "$tls_dir/api-tls.conf"
            echo "Proxying to the API over HTTPS"
            ;;
        *)
            echo "error: API_SCHEME must be http or https" >&2
            exit 1 ;;
    esac

    envsubst '$API_PORT $API_SERVER $API_SCHEME $UI_PORT $UI_LISTEN_SSL $TLS_CERT_FILE $TLS_KEY_FILE $NGINX_ROOT $UI_PATH $BASE_URL $PROXY_CONNECT_TIMEOUT $PROXY_SEND_TIMEOUT $PROXY_READ_TIMEOUT $INFERENCE_PROXY_READ_TIMEOUT' \
        < /etc/nginx/conf.d/default.nginx.conf.template \
        > /etc/nginx/conf.d/default.nginx.conf
fi
echo "Starting OpenCost UI version $VERSION ($HEAD)"

# Run the parent (nginx) container's entrypoint script
exec /docker-entrypoint.sh "$@"
