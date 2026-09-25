export interface ModelConfig {
	provider: string;
	model: string;
	version?: string;
}
export interface Citation {
	url: string;
	domain: string;
	title?: string;
	citationIndex: number;
}
export interface ScrapeResult {
	textContent: string;
	rawOutput: unknown;
	webQueries: string[];
	citations: Citation[];
	modelVersion?: string;
	screenshot?: Buffer;
}
export interface ProviderOptions {
	webSearch?: boolean;
	version?: string;
}
export type ProviderAccess = "scraped" | "api";
export interface Provider {
	id: string;
	name: string;
	access: ProviderAccess;
	accessFor?(config: ModelConfig): ProviderAccess;
	docsAnchor?: string;
	isConfigured(): boolean;
	run(model: string, prompt: string, options?: ProviderOptions): Promise<ScrapeResult>;
	validateTarget?(config: ModelConfig): string | null;
}
