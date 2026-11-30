import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', redirectTo: 'studio', pathMatch: 'full' },
  {
    path: 'studio',
    loadComponent: () => import('./features/studio/studio.component').then((m) => m.StudioComponent),
  },
  {
    path: 'room/:id',
    loadComponent: () => import('./features/studio/studio.component').then((m) => m.StudioComponent),
  },
  { path: '**', redirectTo: 'studio' },
];
