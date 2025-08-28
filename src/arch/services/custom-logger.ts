class Logger {
  info(message: string, ...optional: any[]) {
    console.log(`[INFO] ${message}`, ...optional);
  }

  warn(message: string, ...optional: any[]) {
    console.warn(`[WARN] ${message}`, ...optional);
  }

  error(message: string, ...optional: any[]) {
    console.error(`[ERROR] ${message}`, ...optional);
  }
}

// экспортируем один экземпляр
export const customLogger = new Logger();
