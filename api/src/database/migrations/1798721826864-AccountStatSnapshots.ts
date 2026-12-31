import type { MigrationInterface, QueryRunner } from 'typeorm';

/** Followers, following, posts and likes per account over time. */
export class AccountStatSnapshots1798721826864 implements MigrationInterface {
  name = 'AccountStatSnapshots1798721826864';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "account_stat_snapshots" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "accountId" uuid NOT NULL, "capturedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "followers" bigint, "following" bigint, "posts" bigint, "likes" bigint, "raw" jsonb NOT NULL DEFAULT '{}', CONSTRAINT "PK_2325120bd21d17c4683c664957e" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_130df531774c5c400151ee6a91" ON "account_stat_snapshots" ("accountId", "capturedAt") `,
    );
    await queryRunner.query(
      `ALTER TABLE "account_stat_snapshots" ADD CONSTRAINT "FK_eadbb5c6b2f5c30248ac8d15f27" FOREIGN KEY ("accountId") REFERENCES "social_accounts"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "account_stat_snapshots" DROP CONSTRAINT "FK_eadbb5c6b2f5c30248ac8d15f27"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_130df531774c5c400151ee6a91"`,
    );
    await queryRunner.query(`DROP TABLE "account_stat_snapshots"`);
  }
}
