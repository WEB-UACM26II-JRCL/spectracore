import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  readonly title = signal('SpectraCore');
  readonly darkTheme = signal(true);

  toggleTheme(): void {
    const next = !this.darkTheme();
    this.darkTheme.set(next);
    document.documentElement.setAttribute('data-theme', next ? 'dark' : 'light');
  }
}
