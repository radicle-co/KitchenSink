/** A NestJS route handler, as a guard or a metadata read receives it: a function identity, never called here. */
export type RouteHandler = (...args: never[]) => unknown;

/** A controller class, read only for its prototype and its name. */
interface ControllerClass<Controller extends object> {
    readonly name: string;
    readonly prototype: Controller;
}

function isRouteHandler(value: unknown): value is RouteHandler {
    return typeof value === 'function';
}

/**
 * A controller's handler, read by name from its prototype. NestJS keeps route metadata on the handler function itself.
 *
 * @param controllerClass - The controller class.
 * @param name - The handler's method name.
 * @returns The handler function, for a metadata read or an `ExecutionContext` double. Pure.
 * @throws Error when the controller has no such method, so a rename fails here and not as a missing metadata key.
 */
export function handlerOf<Controller extends object>(
    controllerClass: ControllerClass<Controller>,
    name: keyof Controller & string,
): RouteHandler {
    const handler: unknown = controllerClass.prototype[name];

    if (!isRouteHandler(handler)) {
        throw new Error(`${controllerClass.name} has no handler named ${name}`);
    }

    return handler;
}
