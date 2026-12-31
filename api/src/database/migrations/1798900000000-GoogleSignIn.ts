import { MigrationInterface, QueryRunner } from 'typeorm';

export class GoogleSignIn1798900000000 implements MigrationInterface {
  name = 'GoogleSignIn1798900000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "users" ADD "googleId" character varying(255)`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "passwordHash" DROP NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_f382af58ab36057334fb262efd" ON "users"  ("googleId") `,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Accounts that only log in with Google can't get a password back; never delete them here.
    const [{ count }] = await queryRunner.query(
      `SELECT count(*)::int AS count FROM "users" WHERE "passwordHash" IS NULL`,
    );
    if (count > 0)
      throw new Error(
        `${count} user(s) log in only with Google; they need a password before this can be reverted.`,
      );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f382af58ab36057334fb262efd"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "passwordHash" SET NOT NULL`,
    );
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "googleId"`);
  }
}
