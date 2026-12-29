using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace TavoloFlow.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AutomaticOnlineClosure : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.Sql("""
                UPDATE orders AS o
                SET kitchen_starts_at = NULL
                FROM dining_sessions AS s JOIN restaurants AS r ON r.id = s.restaurant_id
                WHERE o.dining_session_id = s.id AND o.restaurant_id = s.restaurant_id
                  AND r.online_enabled AND NOT r.dine_in_enabled
                  AND s.status = 'ACTIVE' AND s.channel = 'PICKUP'
                  AND o.kitchen_starts_at IS NOT NULL;
                """);

            migrationBuilder.DropCheckConstraint(
                name: "ck_session_close_reason",
                table: "dining_sessions");

            migrationBuilder.AlterColumn<string>(
                name: "close_reason",
                table: "dining_sessions",
                type: "character varying(16)",
                maxLength: 16,
                nullable: true,
                oldClrType: typeof(string),
                oldType: "character varying(10)",
                oldMaxLength: 10,
                oldNullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_session_close_reason",
                table: "dining_sessions",
                sql: "close_reason IS NULL OR close_reason IN ('PAID', 'VOIDED') OR (close_reason = 'EMPTY' AND channel = 'DINE_IN') OR (close_reason IN ('NO_SHOW', 'AUTO_CLOSED') AND channel <> 'DINE_IN')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "ck_session_close_reason",
                table: "dining_sessions");

            migrationBuilder.AlterColumn<string>(
                name: "close_reason",
                table: "dining_sessions",
                type: "character varying(10)",
                maxLength: 10,
                nullable: true,
                oldClrType: typeof(string),
                oldType: "character varying(16)",
                oldMaxLength: 16,
                oldNullable: true);

            migrationBuilder.AddCheckConstraint(
                name: "ck_session_close_reason",
                table: "dining_sessions",
                sql: "close_reason IS NULL OR close_reason IN ('PAID', 'VOIDED') OR (close_reason = 'EMPTY' AND channel = 'DINE_IN') OR (close_reason = 'NO_SHOW' AND channel <> 'DINE_IN')");
        }
    }
}
