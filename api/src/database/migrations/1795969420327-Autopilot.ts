import { MigrationInterface, QueryRunner } from 'typeorm';

export class Autopilot1795969420327 implements MigrationInterface {
  name = 'Autopilot1795969420327';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "autopilots" ("id" uuid NOT NULL DEFAULT gen_random_uuid(), "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "workspaceId" uuid NOT NULL, "enabled" boolean NOT NULL DEFAULT false, "brief" text NOT NULL, "accountIds" jsonb NOT NULL DEFAULT '[]', "postsPerWeekPerAccount" integer NOT NULL DEFAULT '4', "weeksAhead" integer NOT NULL DEFAULT '5', "useTrends" boolean NOT NULL DEFAULT true, "runningSince" TIMESTAMP WITH TIME ZONE, "lastRunAt" TIMESTAMP WITH TIME ZONE, "lastRunPosts" integer, "lastError" text, CONSTRAINT "REL_bb73789ac439a645018e41a29c" UNIQUE ("workspaceId"), CONSTRAINT "PK_3af570546f9e1babb74779eb062" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "autopilots" ADD CONSTRAINT "FK_bb73789ac439a645018e41a29c5" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "autopilots" DROP CONSTRAINT "FK_bb73789ac439a645018e41a29c5"`,
    );
    await queryRunner.query(`DROP TABLE "autopilots"`);
  }
}
