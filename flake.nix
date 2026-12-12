{
  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    systems.url = "github:nix-systems/default";
  };

  outputs =
    {
      self,
      nixpkgs,
      systems,
      ...
    }@inputs:
    let
      supportedSystems = builtins.filter (system: system != "x86_64-darwin") (import systems);
      forEachSystem = nixpkgs.lib.genAttrs supportedSystems;
    in
    {
      packages = forEachSystem (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          nodejs = pkgs.nodejs-slim_26;
          pnpm = pkgs.pnpm_12.override { nodejs-slim = nodejs; };

          # Only reinstall dependencies when an input to pnpm changes. Keep production
          # modules in their own output so Docker can reuse that layer across commits.
          modules = pkgs.stdenvNoCC.mkDerivation (finalAttrs: {
            pname = "rekisteri-modules";
            version = "1";
            outputs = [ "out" "prod" ];
            src = pkgs.lib.fileset.toSource {
              root = ./.;
              fileset = pkgs.lib.fileset.unions [
                ./package.json
                ./pnpm-lock.yaml
                ./pnpm-workspace.yaml
              ];
            };
            nativeBuildInputs = [
              nodejs
              pnpm
              pkgs.pnpmConfigHook
            ];
            pnpmDeps = pkgs.fetchPnpmDeps {
              pname = "rekisteri";
              inherit (finalAttrs) src;
              inherit pnpm;
              fetcherVersion = 4;
              hash = "sha256-nQdIrkxI5lL0x5knJzKM6D3E9OGMpFIODFa4GFx23wA=";
            };
            dontFixup = true;
            installPhase = ''
              mv node_modules $out
              pnpm install --prod --offline --frozen-lockfile --ignore-scripts
              # Node resolves imports from nested packages through ancestor node_modules directories.
              mkdir -p $prod
              mv node_modules $prod/
            '';
          });

          default = pkgs.stdenvNoCC.mkDerivation {
            pname = "rekisteri";
            version = self.rev or "dirty";

            src = ./.;

            nativeBuildInputs = [
              nodejs
              pnpm
              pkgs.makeWrapper
            ];

            STRIPE_API_KEY = "sk_test_...";
            STRIPE_WEBHOOK_SECRET = "whsec_...";
            DATABASE_URL = "postgres://root:mysecretpassword@localhost:5432/local";
            PUBLIC_URL = "http://localhost:3000";
            PUBLIC_GIT_COMMIT_SHA = self.rev or "development";
            RP_NAME = "Tietokilta Rekisteri";
            RP_ID = "localhost";
            RP_ORIGIN = "http://localhost:3000";
            SMTP_HOST = "localhost";
            SMTP_PORT = "1025";
            SMTP_USER = "user";
            SMTP_PASS = "pass";
            SMTP_FROM = "noreply@...";

            passthru.pnpmDeps = modules.pnpmDeps;
            # The frozen install already ran in modules. Its temporary pnpm store
            # is gone, so a pre-script reinstall would tear down the copied tree.
            pnpm_config_pm_on_fail = "ignore";
            pnpm_config_verify_deps_before_run = "false";

            installPhase = ''
              runHook preInstall
              # Vite and typesafe-i18n write temporary files inside node_modules.
              cp -r ${modules} node_modules
              chmod u+w node_modules node_modules/typesafe-i18n
              pnpm build

              mkdir -p $out/{bin,lib}

              cp -r build $out/lib/server
              cp -r drizzle $out/lib/drizzle
              cp src/start-with-migrations.ts $out/lib/start.ts
              cp src/oidc-mount.ts $out/lib/oidc-mount.ts
              ln -s ${modules.prod}/node_modules $out/lib/node_modules

              makeWrapper ${nodejs}/bin/node $out/bin/rekisteri \
                --chdir $out/lib \
                --add-flag $out/lib/start.ts \
                --set NODE_ENV production

              runHook postInstall
            '';
          };
        in
        {
          inherit default;
          docker = pkgs.dockerTools.buildLayeredImage {
            name = "rekisteri";
            tag = "latest";
            contents = [
              pkgs.cacert # Add CA certificates for HTTPS requests
            ];
            config = {
              Cmd = [
                "${default}/bin/rekisteri"
              ];
              ExposedPorts = {
                "3000/tcp" = { };
              };
              Env = [
                "SSL_CERT_FILE=${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt"
              ];
            };
          };
        }
      );

      devShells = forEachSystem (
        system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          nodejs = pkgs.nodejs_26;
          pnpm = pkgs.pnpm_12.override { nodejs-slim = pkgs.nodejs-slim_26; };
        in
        {
          default = pkgs.mkShell {
            buildInputs = [
              nodejs
              pnpm
            ];
          };
        }
      );
    };
}
