[![License](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)

# OpenCost UI

<img src="public/logo.png"/>

This is the web UI for the [OpenCost](http://github.com/opencost/opencost) project. You can learn more about the [User Interface](https://www.opencost.io/docs/installation/ui) in the OpenCost docs.

[![OpenCost UI Walkthrough](https://img.youtube.com/vi/lCP4Ci9Kcdg/maxresdefault.jpg)](https://youtu.be/lCP4Ci9Kcdg)
_OpenCost UI Walkthrough_

## Installing

See [Installation Guide](https://opencost.io/docs/installation/install) for the full instructions.

## Using

After following the installation instructions, access the UI by port forwarding:

```
kubectl port-forward --namespace opencost service/opencost 9090
```

## Running Locally

The UI can be run locally using the `npm run serve` command.

```sh
$ npm install
...
$ npm run serve
> opencost-ui@0.1.0 serve
> npx parcel serve src/index.html

Server running at http://localhost:1234
✨ Built in 1.96s
```

And can have a custom URL backend prefix.

```sh
BASE_URL=http://localhost:9090/test npm run serve

> opencost-ui@0.1.0 serve
> npx parcel serve src/index.html

Server running at http://localhost:1234
✨ Built in 772ms
```

In addition, similar behavior can be replicated with the docker container:

```sh
$ docker run -e BASE_URL_OVERRIDE=test -p 9091:9090 -d opencost-ui:latest
$ curl localhost:9091
<html gibberish>
```

## Overriding the Base API URL

For some use cases such as the case of [OpenCost deployed behind an ingress controller](https://github.com/opencost/opencost/issues/1677), it is useful to override the `BASE_URL` variable responsible for requests sent from the UI to the API. This means that instead of sending requests to `<domain>/model/allocation/compute/etc`, requests can be sent to `<domain>/{BASE_URL_OVERRIDE}/allocation/compute/etc`. To do this, supply the environment variable `BASE_URL_OVERRIDE` to the docker image.

```sh
$ docker run -p 9091:9090 -e BASE_URL_OVERRIDE=anything -d opencost-ui:latest
```

## Overriding the Base UI URL Path

To serve the web interface under a path other than the root (`/`), you need to build a custom image using the `vite_basename` build argument.  
For example, you can clone this project and run:

```sh
$ docker build --build-arg vite_basename=/anything --tag opencost-ui:latest .
```

This ensures that all static assets are served from the specified path.

Once the container is running, the UI will be accessible at `<domain>/{vite_basename}`.

## Serving the UI over HTTPS

The container serves HTTPS when both `TLS_CERT_FILE` and `TLS_KEY_FILE` are set to the paths of a PEM certificate (chain) and its private key, for example from a mounted `kubernetes.io/tls` Secret. TLS is off by default, and nothing changes when neither variable is set.

- The UI port (`UI_PORT`, default `9090`) then serves HTTPS only. There is no plain HTTP listener and no redirect, so health checks such as `/healthz` must use HTTPS too.
- TLS 1.2 and 1.3 are accepted. TLS 1.2 is limited to the cipher suites of Mozilla's "intermediate" configuration (ECDHE with AES-GCM or ChaCha20-Poly1305). TLS 1.3 uses OpenSSL's default cipher suites.
- nginx checks the certificate and key files for changes at most every 60 seconds and uses a rotated certificate (for example one renewed by cert-manager) without a restart.
- Setting only one of the two variables, or a path that is not the absolute path of a readable file, stops the container at start with an error.

```sh
$ docker run -p 9090:9090 -v /path/to/tls:/tls:ro \
    -e TLS_CERT_FILE=/tls/tls.crt -e TLS_KEY_FILE=/tls/tls.key \
    -d opencost-ui:latest
```

## Connecting to an API that serves HTTPS

If the OpenCost API serves HTTPS (`TLS_CERT_FILE` and `TLS_KEY_FILE` set on the exporter), set `API_SCHEME=https` so that nginx proxies to `https://API_SERVER:API_PORT`. To verify the API's certificate, also set `API_CA_FILE` to a PEM CA bundle. The certificate must then be valid for the name in `API_SERVER`. Without `API_CA_FILE` the connection is encrypted but the certificate is not verified. nginx connects with TLS 1.2 or 1.3, and with the same TLS 1.2 cipher suites as the UI listener.

```sh
$ docker run -p 9090:9090 -v /path/to/ca:/ca:ro \
    -e API_SERVER=opencost.opencost.svc -e API_PORT=9003 \
    -e API_SCHEME=https -e API_CA_FILE=/ca/ca.crt \
    -d opencost-ui:latest
```

These variables apply to the nginx configuration that the image renders at start. The entrypoint writes the TLS settings to `/etc/nginx/conf.d/opencost-ui.d/`, next to the rendered configuration, and creates that directory only when TLS or `API_SCHEME=https` is set. When the configuration is mounted at `/etc/nginx/conf.d/default.nginx.conf` instead, as the Helm chart does, the mounted file controls TLS.
