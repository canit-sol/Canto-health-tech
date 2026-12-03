import React, { createContext, useContext, useState, useEffect, useMemo, useCallback, ReactNode } from 'react';

export interface RouteMatch {
  pathname: string;
  search: string;
  queryParams: URLSearchParams;
  route: 'home' | 'directory' | 'privacy' | 'hospital' | 'hospital-doctors' | 'hospital-doctor' | 'doctor' | 'doctor-dashboard' | 'book-date' | 'developer-login' | 'developer-admin' | 'hospital-admin-login' | 'hospital-admin-setup' | 'hospital-admin-dashboard' | 'login' | 'patient-hospital-flow' | 'patient-doctor-direct' | 'design-system' | 'unknown';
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

function parseRoute(pathname: string, search: string): RouteMatch {
  const queryParams = new URLSearchParams(search);

  // Permanent redirects for old links
  if (pathname === '/branches' || pathname === '/specialities') {
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/directory?type=hospitals');
    }
    return {
      pathname: '/directory',
      search: '?type=hospitals',
      queryParams: new URLSearchParams('?type=hospitals'),
      route: 'directory',
      params: {},
    };
  }

  // Exact home
  if (pathname === '/' || pathname === '') {
    return { pathname, search, queryParams, route: 'home', params: {} };
  }

  // Central Common Login Point
  if (pathname === '/login' || pathname === '/signin' || pathname === '/auth') {
    return { pathname, search, queryParams, route: 'login', params: {} };
  }

  // Dedicated Developer Admin Portal Routes
  if (pathname === '/developer/login' || pathname === '/developer/signin') {
    return { pathname, search, queryParams, route: 'developer-login', params: {} };
  }

  if (pathname === '/developer' || pathname.startsWith('/developer/') || pathname === '/admin/console') {
    return { pathname, search, queryParams, route: 'developer-admin', params: {} };
  }


  // Dedicated Doctor Workspace Route
  if (pathname === '/doctor/dashboard' || pathname === '/doctor/dashboard/') {
    return { pathname, search, queryParams, route: 'doctor-dashboard', params: {} };
  }

  // Dedicated Hospital Admin Portal Routes
  if (pathname === '/hospital-admin/login') {
    return { pathname, search, queryParams, route: 'hospital-admin-login', params: {} };
  }

  if (pathname === '/hospital-admin/setup-password' || pathname === '/hospital-admin/invite') {
    return { pathname, search, queryParams, route: 'hospital-admin-setup', params: {} };
  }

  if (
    pathname === '/hospital-admin/dashboard' || 
    pathname === '/hospital-admin' ||
    pathname === '/admin' ||
    pathname === '/admin/overview' ||
    pathname === '/admin/appointments' ||
    pathname === '/admin/doctors' ||
    pathname === '/admin/branches' ||
    pathname === '/admin/departments'
  ) {
    const subSection = pathname.startsWith('/admin/') ? pathname.replace('/admin/', '') : (queryParams.get('tab') || 'overview');
    return { 
      pathname, 
      search, 
      queryParams, 
      route: 'hospital-admin-dashboard', 
      params: { section: subSection } 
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

  // Directory
  if (pathname === '/directory') {
    return { pathname, search, queryParams, route: 'directory', params: {} };
  }

  // /book/date
  if (pathname === '/book/date') {
    return {
      pathname,
      search,
      queryParams,
      route: 'book-date',
      params: {},
    };
  }

  // /hospital/[hospitalSlug]/doctors
  const hospDocsMatch = pathname.match(/^\/(?:hospital|hospitals)\/([^/]+)\/doctors\/?$/);
  if (hospDocsMatch) {
    return {
      pathname,
      search,
      queryParams,
      route: 'hospital-doctors',
      params: { slug: hospDocsMatch[1] },
    };
  }

  // /hospital/[hospitalSlug]/[doctorSlug] (Nested Doctor-specific hospital booking route)
  const hospDocMatch = pathname.match(/^\/(?:hospital|hospitals)\/([^/]+)\/(?!doctors$)([^/]+)\/?$/);
  if (hospDocMatch) {
    return {
      pathname,
      search,
      queryParams,
      route: 'hospital-doctor',
      params: { hospitalSlug: hospDocMatch[1], doctorSlug: hospDocMatch[2] },
    };
  }

  // /hospital/[slug]
  const hospMatch = pathname.match(/^\/(?:hospital|hospitals)\/([^/]+)\/?$/);
  if (hospMatch) {
    return {
      pathname,
      search,
      queryParams,
      route: 'hospital',
      params: { slug: hospMatch[1] },
    };
  }

  // /doctors/[slug]
  const docMatch = pathname.match(/^\/doctors\/([^/]+)\/?$/);
  if (docMatch) {
    return {
      pathname,
      search,
      queryParams,
      route: 'doctor',
      params: { slug: docMatch[1] },
    };
  }

  // Top-level Two Segments: /:hospitalSlug/:doctorSlug (Slug 2 Direct / Patient Booking)
  const twoSegMatch = pathname.match(/^\/([^/]+)\/([^/]+)\/?$/);
  if (twoSegMatch) {
    const s1 = twoSegMatch[1];
    const s2 = twoSegMatch[2];
    if (s1 !== 'developer' && s1 !== 'hospital-admin' && s1 !== 'admin' && s1 !== 'book' && s1 !== 'api' && s1 !== 'dev' && s1 !== 'doctor') {
      return {
        pathname,
        search,
        queryParams,
        route: 'patient-doctor-direct',
        params: { hospitalSlug: s1, doctorSlug: s2 },
      };
    }
  }

  // Top-level Single Segment: /:hospitalSlug (Slug 1 Hospital Patient Flow)
  const oneSegMatch = pathname.match(/^\/([^/]+)\/?$/);
  if (oneSegMatch) {
    const s1 = oneSegMatch[1];
    if (
      s1 !== 'directory' && 
      s1 !== 'privacy' &&
      s1 !== 'login' && 
      s1 !== 'signin' && 
      s1 !== 'auth' && 
      s1 !== 'developer' && 
      s1 !== 'hospital-admin' && 
      s1 !== 'admin' &&
      s1 !== 'api' &&
      s1 !== 'dev'
    ) {
      return {
        pathname,
        search,
        queryParams,
        route: 'patient-hospital-flow',
        params: { hospitalSlug: s1 },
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

