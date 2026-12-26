import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, ReactNode } from 'react';
import { RESERVED_SLUGS } from './slugUtils';

export interface RouteMatch {
  pathname: string;
  search: string;
  queryParams: URLSearchParams;
  route:
    | 'privacy'
    | 'requirements'
    | 'admin-root'
    | 'admin-hospital'
    | 'admin-hospital-branch'
    | 'admin-hospital-doctor'
    | 'doctor-dashboard'
    | 'developer-login'
    | 'developer-admin'
    | 'hospital-admin-login'
    | 'hospital-admin-setup'
    | 'hospital-admin-dashboard'
    | 'login'
    | 'forgot-password'
    | 'reset-password'
    | 'patient-hospital-landing'
    | 'patient-hospital-flow'
    | 'patient-doctor-direct'
    | 'design-system'
    | 'unknown';
  params: Record<string, string>;
}

interface RouterContextType {
  pathname: string;
  search: string;
  queryParams: URLSearchParams;
  route: RouteMatch['route'];
  params: Record<string, string>;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}

const RouterContext = createContext<RouterContextType | null>(null);

function _storedHospitalSlug(): string {
  if (typeof window === 'undefined') return '';
  try {
    const raw =
      sessionStorage.getItem('canto_hospital_admin_session') ||
      localStorage.getItem('canto_hospital_admin_session');
    if (raw) {
      const parsed = JSON.parse(raw);
      return String(parsed?.hospital?.slug || '').trim();
    }
  } catch {
    // ignore storage parse error
  }
  return '';
}

function parseRoute(pathname: string, search: string): RouteMatch {
  const queryParams = new URLSearchParams(search);

  // Redirect / (and legacy /?portal=...) to /login or canonical /admin
  if (pathname === '/' || pathname === '') {
    const portal = queryParams.get('portal');
    if (portal === 'doctor' || portal === 'admin') {
      if (typeof window !== 'undefined') {
        window.history.replaceState({}, '', '/admin');
      }
      return { pathname: '/admin', search: '', queryParams: new URLSearchParams(), route: 'admin-root', params: {} };
    }
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/login');
    }
    return { pathname: '/login', search: '', queryParams: new URLSearchParams(), route: 'login', params: {} };
  }

  // Central Common Login Point (+ redirects from legacy /developer/login & /hospital-admin/login)
  if (pathname === '/login' || pathname === '/signin' || pathname === '/auth') {
    return { pathname, search, queryParams, route: 'login', params: {} };
  }

  if (pathname === '/developer/login' || pathname === '/developer/signin' || pathname === '/hospital-admin/login') {
    const targetUrl = `/login${search || ''}`;
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', targetUrl);
    }
    return { pathname: '/login', search, queryParams, route: 'login', params: {} };
  }

  // Dedicated Forgot Password Route
  if (pathname === '/forgot-password' || pathname === '/forgot-password/') {
    return { pathname, search, queryParams, route: 'forgot-password', params: {} };
  }

  // Shareable Hospital Requirements Questionnaire (public, pre-onboarding discovery)
  if (pathname === '/requirements' || pathname === '/requirements/') {
    return { pathname, search, queryParams, route: 'requirements', params: {} };
  }

  // Forgot / Reset / Set Password Route
  if (pathname === '/reset-password' || pathname === '/set-password') {
    return { pathname, search, queryParams, route: 'reset-password', params: {} };
  }

  // Legacy Super Admin URL redirect -> /admin or /admin/hospital/<slug>
  if (pathname === '/developer' || pathname.startsWith('/developer/') || pathname === '/admin/console') {
    const hospParam = (queryParams.get('hospital') || '').trim();
    const targetPath = hospParam ? `/admin/hospital/${encodeURIComponent(hospParam)}` : '/admin';
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', targetPath);
    }
    if (hospParam) {
      return { pathname: targetPath, search: '', queryParams: new URLSearchParams(), route: 'admin-hospital', params: { hospitalSlug: hospParam } };
    }
    return { pathname: '/admin', search: '', queryParams: new URLSearchParams(), route: 'admin-root', params: {} };
  }

  // Legacy Doctor Workspace URL redirect -> /admin
  if (pathname === '/doctor/dashboard' || pathname === '/doctor/dashboard/') {
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/admin');
    }
    return { pathname: '/admin', search: '', queryParams: new URLSearchParams(), route: 'admin-root', params: {} };
  }

  // Hospital Admin Invite / Password Setup
  if (pathname === '/hospital-admin/setup-password' || pathname === '/hospital-admin/invite') {
    return { pathname, search, queryParams, route: 'hospital-admin-setup', params: {} };
  }

  // Legacy Hospital Admin Dashboard / Section URL redirects -> /admin or /admin/hospital/<slug>
  if (
    pathname === '/hospital-admin/dashboard' ||
    pathname === '/hospital-admin/dashboard/' ||
    pathname === '/hospital-admin' ||
    pathname === '/admin/overview' ||
    pathname === '/admin/appointments' ||
    pathname === '/admin/doctors' ||
    pathname === '/admin/branches' ||
    pathname === '/admin/departments' ||
    pathname === '/admin/profile'
  ) {
    const subSection = pathname.startsWith('/admin/')
      ? pathname.replace('/admin/', '')
      : queryParams.get('tab') || '';
    const storedSlug = _storedHospitalSlug();
    const baseTarget = storedSlug ? `/admin/hospital/${encodeURIComponent(storedSlug)}` : '/admin';
    const nextParams = new URLSearchParams(search);
    if (subSection && subSection !== 'overview') {
      nextParams.set('tab', subSection);
    }
    const qs = nextParams.toString();
    const fullTarget = qs ? `${baseTarget}?${qs}` : baseTarget;
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', fullTarget);
    }
    return {
      pathname: baseTarget,
      search: qs ? `?${qs}` : '',
      queryParams: nextParams,
      route: storedSlug ? 'admin-hospital' : 'admin-root',
      params: { ...(storedSlug ? { hospitalSlug: storedSlug } : {}), ...(subSection ? { section: subSection } : {}) },
    };
  }

  // Canonical Admin Routes (/admin, /admin/hospital/<slug>, /admin/hospital/<slug>/branch/<slug>, /admin/hospital/<slug>/doctor/<slug>)
  const adminBranchMatch = pathname.match(/^\/admin\/hospital\/([^/]+)\/branch\/([^/]+)\/?$/);
  if (adminBranchMatch) {
    return {
      pathname,
      search,
      queryParams,
      route: 'admin-hospital-branch',
      params: {
        hospitalSlug: decodeURIComponent(adminBranchMatch[1]),
        branchSlug: decodeURIComponent(adminBranchMatch[2]),
        section: queryParams.get('tab') || 'branches',
      },
    };
  }

  const adminDoctorMatch = pathname.match(/^\/admin\/hospital\/([^/]+)\/doctor\/([^/]+)\/?$/);
  if (adminDoctorMatch) {
    return {
      pathname,
      search,
      queryParams,
      route: 'admin-hospital-doctor',
      params: {
        hospitalSlug: decodeURIComponent(adminDoctorMatch[1]),
        doctorSlug: decodeURIComponent(adminDoctorMatch[2]),
        section: queryParams.get('tab') || 'doctors',
      },
    };
  }

  const adminHospitalMatch = pathname.match(/^\/admin\/hospital\/([^/]+)\/?$/);
  if (adminHospitalMatch) {
    return {
      pathname,
      search,
      queryParams,
      route: 'admin-hospital',
      params: {
        hospitalSlug: decodeURIComponent(adminHospitalMatch[1]),
        section: queryParams.get('tab') || 'profile',
      },
    };
  }

  if (pathname === '/admin' || pathname === '/admin/') {
    return {
      pathname: '/admin',
      search,
      queryParams,
      route: 'admin-root',
      params: { section: queryParams.get('tab') || 'profile' },
    };
  }

  // TEMPORARY DEV PREVIEW ROUTE — REMOVE BEFORE PRODUCTION
  if (pathname === '/design-system' || pathname === '/design-system/') {
    return { pathname, search, queryParams, route: 'design-system', params: {} };
  }

  // Privacy Policy Placeholder Page
  if (pathname === '/privacy' || pathname === '/privacy/') {
    return { pathname, search, queryParams, route: 'privacy', params: {} };
  }

  // Old retired routes (/directory, /book/date, /hospital/*, /hospitals/*, /doctors/*) fall through to 404

  // Three segments: /<hospital-slug>/<doctor-slug>/book
  const threeSegMatch = pathname.match(/^\/([^/]+)\/([^/]+)\/book\/?$/);
  if (threeSegMatch) {
    const s1 = threeSegMatch[1].toLowerCase();
    const s2 = threeSegMatch[2].toLowerCase();
    if (!RESERVED_SLUGS.has(s1) && !RESERVED_SLUGS.has(s2)) {
      return {
        pathname,
        search,
        queryParams,
        route: 'patient-doctor-direct',
        params: { hospitalSlug: threeSegMatch[1], doctorSlug: threeSegMatch[2], bookMode: '1' },
      };
    }
  }

  // Two segments: /<hospital-slug>/book  OR  /<hospital-slug>/<doctor-slug>
  const twoSegMatch = pathname.match(/^\/([^/]+)\/([^/]+)\/?$/);
  if (twoSegMatch) {
    const s1 = twoSegMatch[1].toLowerCase();
    const s2 = twoSegMatch[2].toLowerCase();
    if (!RESERVED_SLUGS.has(s1)) {
      if (s2 === 'book') {
        return {
          pathname,
          search,
          queryParams,
          route: 'patient-hospital-flow',
          params: { hospitalSlug: twoSegMatch[1] },
        };
      }
      if (!RESERVED_SLUGS.has(s2)) {
        return {
          pathname,
          search,
          queryParams,
          route: 'patient-doctor-direct',
          params: { hospitalSlug: twoSegMatch[1], doctorSlug: twoSegMatch[2], bookMode: '0' },
        };
      }
    }
  }

  // Single segment: /<hospital-slug> (Hospital Landing Page)
  const oneSegMatch = pathname.match(/^\/([^/]+)\/?$/);
  if (oneSegMatch) {
    const s1 = oneSegMatch[1].toLowerCase();
    if (!RESERVED_SLUGS.has(s1)) {
      return {
        pathname,
        search,
        queryParams,
        route: 'patient-hospital-landing',
        params: { hospitalSlug: oneSegMatch[1] },
      };
    }
  }

  return { pathname, search, queryParams, route: 'unknown', params: {} };
}

export const RouterProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [currentLocation, setCurrentLocation] = useState(() => ({
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
    search: typeof window !== 'undefined' ? window.location.search : '',
  }));

  useEffect(() => {
    const handlePopState = () => {
      setCurrentLocation({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    const [path, queryString] = to.split('?');
    const search = queryString ? `?${queryString}` : '';

    if (options?.replace) {
      window.history.replaceState({}, '', to);
    } else {
      window.history.pushState({}, '', to);
    }

    setCurrentLocation({ pathname: path, search });
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const parsed = useMemo(
    () => parseRoute(currentLocation.pathname, currentLocation.search),
    [currentLocation.pathname, currentLocation.search]
  );

  return (
    <RouterContext.Provider
      value={{
        pathname: parsed.pathname,
        search: parsed.search,
        queryParams: parsed.queryParams,
        route: parsed.route,
        params: parsed.params,
        navigate,
      }}
    >
      {children}
    </RouterContext.Provider>
  );
};

export function useRouter() {
  const context = useContext(RouterContext);
  if (!context) {
    throw new Error('useRouter must be used within a RouterProvider');
  }
  return context;
}

export interface LinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
  replace?: boolean;
}

export const Link: React.FC<LinkProps> = ({ to, replace, onClick, children, ...props }) => {
  const { navigate } = useRouter();
  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onClick) onClick(e);
    if (
      !e.defaultPrevented &&
      e.button === 0 &&
      (!props.target || props.target === '_self') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.shiftKey
    ) {
      e.preventDefault();
      navigate(to, { replace });
    }
  };

  return (
    <a href={to} onClick={handleClick} {...props}>
      {children}
    </a>
  );
};

