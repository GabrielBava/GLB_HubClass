ALTER TABLE "knowledge_areas" ALTER COLUMN "color" SET DEFAULT '#415A77';--> statement-breakpoint
-- Identidade visual da Vero Consórcios: o que ficou salvo com os padrões antigos (laranja Life, Titillium Web,
-- LIFE CLASS e textos do Grupo Life Brasil) volta a seguir os padrões atuais. Personalizações feitas pelo
-- administrador (outros valores) e logotipos enviados não são alterados.
UPDATE "knowledge_areas" SET "color" = '#415A77' WHERE upper("color") = '#F05A00';--> statement-breakpoint
UPDATE "settings" SET "value" = "value" - 'colors' WHERE "key" = 'branding' AND upper("value"->'colors'->>'primary') = '#F05A00';--> statement-breakpoint
UPDATE "settings" SET "value" = "value" - 'fonts' WHERE "key" = 'branding' AND "value"->'fonts'->>'heading' = 'Titillium Web' AND "value"->'fonts'->>'body' = 'Titillium Web';--> statement-breakpoint
UPDATE "settings" SET "value" = "value" - 'platformName' WHERE "key" = 'branding' AND "value"->>'platformName' = 'LIFE CLASS';--> statement-breakpoint
UPDATE "settings" SET "value" = "value" - 'organizationName' WHERE "key" = 'branding' AND "value"->>'organizationName' = 'Grupo Life Brasil';--> statement-breakpoint
UPDATE "settings" SET "value" = "value" - 'tagline' WHERE "key" = 'branding' AND "value"->>'tagline' = 'Universidade corporativa do Grupo Life Brasil. Aprender, praticar e executar.';--> statement-breakpoint
UPDATE "settings" SET "value" = "value" - 'welcomeMessage' WHERE "key" = 'onboarding' AND "value"->>'welcomeMessage' LIKE 'Bem-vindo ao LIFE CLASS! Este é o seu ambiente de aprendizado e desenvolvimento dentro do Grupo Life Brasil.%';--> statement-breakpoint
UPDATE "settings" SET "value" = "value" - 'supportContact' WHERE "key" = 'onboarding' AND "value"->>'supportContact' = 'suporte.lifeclass@exemplo.com.br';
