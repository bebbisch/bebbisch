interface BeforeInstallPromptEvent extends Event {
	readonly platforms: string[];
	prompt(): Promise<void>;
	readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

class PwaManager {
	isOnline = $state(true);
	isStandalone = $state(false);
	isIos = $state(false);
	canInstallNative = $state(false);
	updateAvailable = $state(false);
	showIosGuide = $state(false);

	private deferredPrompt: BeforeInstallPromptEvent | null = null;
	private waitingWorker: ServiceWorker | null = null;
	private initialized = false;

	init() {
		if (this.initialized || typeof window === 'undefined') return;
		this.initialized = true;

		this.isOnline = navigator.onLine;
		this.isStandalone =
			window.matchMedia('(display-mode: standalone)').matches ||
			(navigator as Navigator & { standalone?: boolean }).standalone === true;

		const ua = navigator.userAgent.toLowerCase();
		this.isIos = /iphone|ipad|ipod/.test(ua) && !('MSStream' in window);

		window.addEventListener('online', () => {
			this.isOnline = true;
		});
		window.addEventListener('offline', () => {
			this.isOnline = false;
		});

		window.addEventListener('beforeinstallprompt', (e) => {
			e.preventDefault();
			this.deferredPrompt = e as BeforeInstallPromptEvent;
			this.canInstallNative = true;
		});

		window.addEventListener('appinstalled', () => {
			this.deferredPrompt = null;
			this.canInstallNative = false;
			this.isStandalone = true;
		});

		if ('serviceWorker' in navigator) {
			navigator.serviceWorker.ready
				.then((reg) => {
					if (reg.waiting) {
						this.waitingWorker = reg.waiting;
						this.updateAvailable = true;
					}
					reg.addEventListener('updatefound', () => {
						const newWorker = reg.installing;
						if (!newWorker) return;
						newWorker.addEventListener('statechange', () => {
							if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
								this.waitingWorker = newWorker;
								this.updateAvailable = true;
							}
						});
					});
				})
				.catch(() => {
					// Ignore SW ready errors in dev/unsupported contexts
				});
		}
	}

	get showInstallAction(): boolean {
		return !this.isStandalone && (this.canInstallNative || this.isIos);
	}

	async triggerInstall(): Promise<void> {
		if (this.deferredPrompt) {
			await this.deferredPrompt.prompt();
			const choice = await this.deferredPrompt.userChoice;
			if (choice.outcome === 'accepted') {
				this.canInstallNative = false;
				this.deferredPrompt = null;
			}
			return;
		}
		if (this.isIos) {
			this.showIosGuide = true;
		}
	}

	applyUpdate(): void {
		if (this.waitingWorker) {
			this.waitingWorker.postMessage({ type: 'SKIP_WAITING' });
		}
		window.location.reload();
	}
}

export const pwa = new PwaManager();
