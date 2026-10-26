# forge-helper

A small Java program that runs inside the [Forge](https://github.com/Card-Forge/forge) rules engine and
answers JSON-lines requests on stdin/stdout. The offline Python pipeline uses it to load game positions
and enumerate decisions. It runs only on the developer's machine, never on the public site.

## License

GPL-3.0-or-later, because it links against Forge (GPL-3.0). See [LICENSE](LICENSE); keep this notice and the
`SPDX-License-Identifier: GPL-3.0-or-later` file headers wherever the code is shared.

## Setup

Needs JDK 21 and the repo's `.venv`. From the repo root:

    bash forge-helper/setup-forge.sh

This installs a pinned Maven into `vendor/maven`, shallow-clones Forge `forge-2.0.15` (commit-checked)
into `vendor/forge`, and builds it into `~/.m2`. It downloads several hundred MB and takes a while.
`vendor/` is gitignored.

## Build, test, run

    vendor/maven/bin/mvn -f forge-helper/pom.xml test
    vendor/maven/bin/mvn -f forge-helper/pom.xml package -DskipTests
    cd vendor/forge/forge-gui && java -jar ../../../forge-helper/target/forge-helper.jar

The working directory must be `vendor/forge/forge-gui`: Forge resolves its `res/` directory relative to it.
Forge's own console output is redirected to stderr; stdout carries only protocol lines.

## Protocol

One JSON object per line in, exactly one JSON object per line out. Every reply echoes the request `id`.

Request: `{"id":1,"cmd":"ping"}`

Success: `{"id":1,"ok":true, ...command fields}`

Failure: `{"id":1,"ok":false,"error":<code>,"detail":<text>}` with `error` one of `bad_request`,
`unknown_command`, `unknown_card`, `forge_exception`. A bad line never stops the server.

Commands:

- `ping` -> `{"forge":"2.0.15"}`
