DROP INDEX IF EXISTS "User_recoveryEmail_key";
ALTER TABLE "User" DROP COLUMN "recoveryEmail";
