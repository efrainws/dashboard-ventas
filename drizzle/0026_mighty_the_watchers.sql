CREATE TABLE `commercial_campaign_products` (
	`id` int AUTO_INCREMENT NOT NULL,
	`campaign_id` int NOT NULL,
	`product_id` varchar(36) NOT NULL,
	CONSTRAINT `commercial_campaign_products_id` PRIMARY KEY(`id`),
	CONSTRAINT `commercial_campaign_products_campaign_product_uq` UNIQUE(`campaign_id`,`product_id`)
);
--> statement-breakpoint
CREATE TABLE `commercial_campaigns` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`type` enum('product_offer','active_sale') NOT NULL,
	`start_date` varchar(10) NOT NULL,
	`end_date` varchar(10) NOT NULL,
	`description` text,
	`created_by_id` int NOT NULL,
	`created_by_name` varchar(255) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	`cancelled_at` timestamp,
	`cancelled_by_id` int,
	`cancellation_reason` text,
	`revision` int NOT NULL DEFAULT 1,
	CONSTRAINT `commercial_campaigns_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `commercial_campaigns_start_date_idx` ON `commercial_campaigns` (`start_date`);--> statement-breakpoint
CREATE INDEX `commercial_campaigns_end_date_idx` ON `commercial_campaigns` (`end_date`);--> statement-breakpoint
CREATE INDEX `commercial_campaigns_created_by_idx` ON `commercial_campaigns` (`created_by_id`);