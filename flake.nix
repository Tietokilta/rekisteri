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

          default = pkgs.stdenv.mkDerivation (finalAttrs: {
            pname = "rekisteri";
            version = self.rev or "dirty";

            src = ./.;

            nativeBuildInputs = [
              nodejs
              pnpm
              pkgs.pnpmConfigHook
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

            pnpmDeps = pkgs.fetchPnpmDeps {
              inherit (finalAttrs) pname version src;
              inherit pnpm;
              fetcherVersion = 4;
              hash = "sha256-uPfR1PmKfpGt7NeuCCroP66/3VTZqAfdpx2aF947q6w=";
            };

            # The output is JS and node_modules without ELF files, and makeWrapper already writes
            # the Nix bash path on $out/bin/rekisteri, so skip fixup passes that walk node_modules
            dontStrip = true;
            dontPatchELF = true;
            dontPatchShebangs = true;
            noAuditTmpdir = true;

            installPhase = ''
              runHook preInstall
              pnpm build

              mkdir -p $out/{bin,lib}

              cp -r build $out/lib/server
              cp -r drizzle $out/lib/drizzle
              cp src/start-with-migrations.ts $out/lib/start.ts
              cp src/oidc-mount.ts $out/lib/oidc-mount.ts
              rm -rf node_modules
              pnpm install --prod --offline --frozen-lockfile --ignore-scripts
              cp -r node_modules $out/lib


              makeWrapper ${nodejs}/bin/node $out/bin/rekisteri \
                --chdir $out/lib \
                --add-flag $out/lib/start.ts \
                --set NODE_ENV production

              runHook postInstall
            '';
          });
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
