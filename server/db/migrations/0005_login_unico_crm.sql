CREATE TABLE "sso_tokens" (
	"jti" text PRIMARY KEY NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Nome padrão passa a ser "Vero Academy": quem salvou a identidade com o padrão anterior ("Vero Class") segue o novo padrão.
UPDATE "settings" SET "value" = "value" - 'platformName' WHERE "key" = 'branding' AND "value"->>'platformName' = 'Vero Class';--> statement-breakpoint
UPDATE "settings" SET "value" = "value" - 'welcomeMessage' WHERE "key" = 'onboarding' AND "value"->>'welcomeMessage' LIKE 'Boas-vindas ao Vero Class! Este é o seu ambiente de aprendizado e desenvolvimento dentro da Vero Consórcios.%';
